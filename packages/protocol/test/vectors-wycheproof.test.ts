// The edge cases of Project Wycheproof, run through the functions the application calls.
// Wycheproof (https://github.com/C2SP/wycheproof) collects inputs built to make an implementation
// slip, each published with the answer it has to give. The files are in vectors/wycheproof, and
// vectors/README.md says where each one came from.
//
// How a case is read, from its "result":
//   valid       the function has to give the published output;
//   invalid     the function has to refuse, or give another output;
//   acceptable  both are allowed. The tests below state which of the two this implementation
//               does for each flag of such a case, so a change of behaviour shows up as a failure.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { decrypt, encrypt, fromHex, hkdfSha256, toHex, verify, x25519SharedSecret } from '../src/index.ts';

type Case<Fields> = Fields & { tcId: number; flags: string[]; result: 'valid' | 'invalid' | 'acceptable' };
type File<Group, Fields> = { testGroups: (Group & { tests: Case<Fields>[] })[] };

function load<Group, Fields>(name: string): File<Group, Fields> {
  return JSON.parse(readFileSync(new URL(`./vectors/wycheproof/${name}`, import.meta.url), 'utf8'));
}

/** For each flag, how many cases went each way. A case with two flags is counted under both. */
type Tally = Record<string, Record<string, number>>;

function count(tally: Tally, flags: string[], outcome: string): void {
  for (const flag of flags) {
    tally[flag] ??= {};
    tally[flag][outcome] = (tally[flag][outcome] ?? 0) + 1;
  }
}

test('X25519: the 518 cases of x25519_test.json', (t) => {
  const file = load<object, { public: string; private: string; shared: string }>('x25519_test.json');
  const acceptable: Tally = {};
  const counted = { valid: 0, computed: 0, refused: 0 };
  for (const group of file.testGroups) {
    for (const c of group.tests) {
      let shared: string | undefined;
      try {
        shared = toHex(x25519SharedSecret(fromHex(c.private), fromHex(c.public)));
      } catch {
        // refused
      }
      if (c.result === 'valid') {
        assert.equal(shared, c.shared, `case ${c.tcId}`);
        counted.valid++;
        continue;
      }
      assert.equal(c.result, 'acceptable');
      // An acceptable case may be refused, but a secret that is computed has to be the published one.
      if (shared !== undefined) assert.equal(shared, c.shared, `case ${c.tcId}`);
      // The one thing this implementation refuses is a public key of low order, for which the shared
      // secret is all zeros whatever the private key is (the check of RFC 7748, section 6.1).
      assert.equal(shared === undefined, c.flags.includes('ZeroSharedSecret'), `case ${c.tcId}`);
      counted[shared === undefined ? 'refused' : 'computed']++;
      count(acceptable, c.flags, shared === undefined ? 'refused' : 'computed');
    }
  }
  assert.deepEqual(counted, { valid: 264, computed: 223, refused: 31 });
  assert.deepEqual(acceptable, {
    Twist: { computed: 216, refused: 5 },
    SpecialPublicKey: { computed: 38, refused: 12 },
    SmallPublicKey: { refused: 8 },
    LowOrderPublic: { refused: 31 },
    ZeroSharedSecret: { refused: 31 },
    NonCanonicalPublic: { computed: 13, refused: 6 },
    Ktv: { computed: 1 },
    EdgeCaseShared: { computed: 8 },
    EdgeCaseMultiplication: { computed: 170, refused: 5 },
  });
  t.diagnostic(`518 cases: 264 valid gave the published secret; of 254 acceptable, 223 gave it and 31 were refused, all 31 with an all-zero secret`);
});

test('Ed25519: the 210 cases of ed25519_test.json', (t) => {
  const file = load<{ publicKey: { pk: string } }, { msg: string; sig: string }>('ed25519_test.json');
  const acceptable: Tally = {};
  const counted = { valid: 0, invalid: 0, acceptable: 0 };
  for (const group of file.testGroups) {
    const publicKey = fromHex(group.publicKey.pk);
    for (const c of group.tests) {
      const accepted = verify(fromHex(c.sig), fromHex(c.msg), publicKey);
      if (c.result === 'acceptable') count(acceptable, c.flags, accepted ? 'accepted' : 'refused');
      else assert.equal(accepted, c.result === 'valid', `case ${c.tcId}, ${c.flags.join(' ')}`);
      counted[c.result]++;
    }
  }
  // The invalid cases include signatures that were changed and still fit the equation (malleability),
  // encodings that are not the canonical one, and signatures cut short or made longer.
  assert.deepEqual(counted, { valid: 117, invalid: 64, acceptable: 29 });
  assert.deepEqual(acceptable, {
    // A public key that is one of the 8 points of small order. For the neutral point any message has a
    // signature that anyone can compute. This implementation refuses all 8.
    SmallOrderPublicKey: { refused: 8 },
    // A public key that is an ordinary key plus a point of small order, with a signature that fits the
    // equation of RFC 8032, section 5.1.7. This implementation accepts them. Only the holder of the
    // private key can make such a signature. The risk the source names is that verifiers with different
    // rules disagree about it, and every verifier of the application runs this same code.
    MixedOrderPublicKey: { accepted: 21 },
  });
  t.diagnostic(`210 cases: 117 valid accepted, 64 invalid refused; of 29 acceptable, 8 with a public key of small order refused and 21 with a public key of mixed order accepted`);
});

test('AES-256-GCM: the 66 cases of aes_gcm_test.json with a 96-bit nonce and a 128-bit tag', (t) => {
  type Group = { keySize: number; ivSize: number; tagSize: number };
  const file = load<Group, { key: string; iv: string; aad: string; msg: string; ct: string; tag: string }>('aes_gcm_test.json');
  const counted = { valid: 0, invalid: 0 };
  for (const group of file.testGroups) {
    assert.deepEqual([group.keySize, group.ivSize, group.tagSize], [256, 96, 128]);
    for (const c of group.tests) {
      const [key, nonce, associatedData] = [fromHex(c.key), fromHex(c.iv), fromHex(c.aad)];
      assert.notEqual(c.result, 'acceptable');
      if (c.result === 'valid') {
        assert.equal(toHex(encrypt(key, nonce, fromHex(c.msg), associatedData)), c.ct + c.tag, `case ${c.tcId}`);
        assert.equal(toHex(decrypt(key, nonce, fromHex(c.ct + c.tag), associatedData)), c.msg, `case ${c.tcId}`);
        counted.valid++;
      } else {
        // Every invalid case of this group is a valid ciphertext whose tag was changed.
        assert.deepEqual(c.flags, ['ModifiedTag']);
        assert.throws(() => decrypt(key, nonce, fromHex(c.ct + c.tag), associatedData), `case ${c.tcId}`);
        counted.invalid++;
      }
    }
  }
  assert.deepEqual(counted, { valid: 39, invalid: 27 });
  t.diagnostic(`66 cases: 39 valid encrypted and decrypted to the published bytes, 27 with a changed tag refused`);
});

test('HKDF-SHA-256: the 86 cases of hkdf_sha256_test.json', (t) => {
  const file = load<object, { ikm: string; salt: string; info: string; size: number; okm: string }>('hkdf_sha256_test.json');
  const counted = { valid: 0, invalid: 0 };
  for (const group of file.testGroups) {
    for (const c of group.tests) {
      const derive = (): string => toHex(hkdfSha256(fromHex(c.ikm), fromHex(c.salt), fromHex(c.info), c.size));
      assert.notEqual(c.result, 'acceptable');
      if (c.result === 'valid') {
        assert.equal(derive(), c.okm, `case ${c.tcId}`);
        counted.valid++;
      } else {
        // Every invalid case asks for more output than HKDF can give, 255 times the size of the hash.
        assert.deepEqual(c.flags, ['SizeTooLarge']);
        assert.throws(derive, `case ${c.tcId}`);
        counted.invalid++;
      }
    }
  }
  assert.deepEqual(counted, { valid: 83, invalid: 3 });
  t.diagnostic(`86 cases: 83 valid gave the published output, 3 that ask for too much output refused`);
});
