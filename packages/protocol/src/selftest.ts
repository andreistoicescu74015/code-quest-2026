// A self-test that runs wherever the application runs: the phone, the browser and Node.
// It checks the cryptography against published test vectors, so that a device whose
// JavaScript engine computes something different is caught before any key is made on it.

import { AEAD_AES_256_GCM, KDF_HKDF_SHA256, KEM_DHKEM_X25519_HKDF_SHA256 } from '@panva/hpke-noble';
import { CipherSuite } from 'hpke';

import { decrypt, encrypt, hkdfSha256, newSigningKeyPair, randomBytes, sha256, sign, signingPublicKey, verify, x25519PublicKey, x25519SharedSecret } from './crypto.ts';
import { equalBytes, fromB64u, fromHex, fromUtf8, signingInput, toB64u, toHex, utf8 } from './encoding.ts';
import { BOX_PUBLIC_BYTES, deriveBoxKeyPair, hpkeOpen, newBoxKeyPair, unwrapKey, wrapKey, WRAP_BYTES } from './wrap.ts';

export type SelfTestResult = {
  /** Which check this is. The interface turns it into a label. */
  id: string;
  ok: boolean;
  /** How long the check took, in milliseconds. */
  ms: number;
  /** What was measured when the check passed, or the reason when it failed. */
  detail: string;
};

type Check = { id: string; run: () => string | Promise<string> };

function clock(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

function expectHex(actual: Uint8Array, expected: string, what: string): void {
  if (toHex(actual) !== expected) throw new Error(`${what} is wrong`);
}

function expectFailure(action: () => unknown, what: string): void {
  try {
    action();
  } catch {
    return;
  }
  throw new Error(`${what} was accepted`);
}

async function expectRejection(action: () => Promise<unknown>, what: string): Promise<void> {
  try {
    await action();
  } catch {
    return;
  }
  throw new Error(`${what} was accepted`);
}

/**
 * Runs an action with Math.random replaced by a function that throws.
 * Some libraries fall back to Math.random when the secure generator is missing.
 * With this in place such a fallback stops the test and cannot pass unnoticed.
 */
async function withoutMathRandom<T>(action: () => T | Promise<T>): Promise<T> {
  const original = Math.random;
  Math.random = () => {
    throw new Error('Math.random was used as a source of random bytes');
  };
  try {
    return await action();
  } finally {
    Math.random = original;
  }
}

/**
 * draft-ietf-hpke-pq-05, Appendix A.5: base mode, MLKEM768-X25519, HKDF-SHA256, ChaCha20Poly1305, sequence 0.
 * The public key of the recipient is 1216 bytes long and is given here by its SHA-256.
 */
const HYBRID_VECTOR = {
  keyingMaterial: 'c8575d137deab99ac98fb0873048c83c3a1f47ef5b409f609c0ca652f58c83e0',
  secretKey: 'b6bfa0299b955e85224df2e468f29eeab377ff3b96d4462b39447a22d32b91be',
  publicKeySha256: 'ad42b3d8669605eb351273b945e2f4bfe62986517b411e606c225d96d4de9099',
  encapsulated: 
    'ab354dd589f74ee0eab7718a630cbec5df1d09058e177cd6dd141d883450ddd7' +
    '0c050d88bed3d07cce23415cab411108cc30906482a71adcb134a56e978a6152' +
    'a8e063b24acd1534f264f10458152a9ed4f1f32b3d480c4f2453b7fdea772014' +
    '6b3ee92cf8a13a4840076f68c911c65fa3db5053fb0aabf79e64cd5e7aa71b2b' +
    '9641e713ec7df552e17d5020f8721ee449b42c888e2a3f87cfd96e3a98c3e7c4' +
    'cd8f647f899570f596bf17d2b6fa2cad19706d9cc3cf09493e1c7ffa0eb2a455' +
    '9ae1d940fdbef97bed383e6ccfdb448d9f1a81805166b32c2af2e16878c6dc46' +
    'ab43323ed9c136b925239782e3c329c31a5cf2a80faf025a80766e244605c27a' +
    'fe4b624d9d8ca99b6ef5439ed1ad044b518c434385acd49f1369ded6624a2832' +
    'a571ccdd70d08b3c04cb1cd3136166f9a485f536f69ec66f0293e840025ccaac' +
    '42f8e5f7c9cb818076c272797047f5e50c1e9f1dab81cfb48fe4c4998b2427f0' +
    '09702b145f34ad8dbc3e7ad4e4023057ba31cd02c4c0545ebf71eb02533e8eaa' +
    '2b2f2690ee1407bf1f66dc5f4d836c45b82f10b720df72d237488a9af1b6dfb4' +
    '741fd613379c2e211e77f7fae6b3734ad81de2d452005334857c4a3cbc82afc7' +
    '428fe510495969b296d24e1a7431f557d48578cf92ae86c0392f0ba73755a9e5' +
    '465c8e3495e4cd2a82d463244341e39414e26c9b242f31d2cf0e46b2aeb11dd5' +
    'e56ec44834350d151344229e410faff2b2ace5c9b3fa12571db1d28da2c71334' +
    '92781dac41b7a7e2bac2260fd12f56939033587824c9dfb17d41b3bceea53763' +
    '193abe0c7c184d5de161ef5312f31fab42478c9a193b868e4d29b2b7624f3ebe' +
    '740f393d03d843cd5327286a579fd2a6e37aca5b64f9316115d612c7781e704e' +
    'a7d182701c5019975cad14fbf4ab3904d4a35acaf0be32d716a1ef5d7188fc41' +
    '8ae9e60744325a3e8001655b756df94c24031c3ce32bd90c0ecdac52ca140fda' +
    'd7f44d04bd0a7e2a726c54cf9793f8784a23296f65da3fd1cbc18300d503c5b2' +
    '7be99b9b0e32d20b3614dc8a999f30c2779dd7886cfd486dc1c93ebcf517b521' +
    '0a4359d9fa1805381f0f2261ff47de01de555d98bc1a30dda557a83007b61636' +
    'abaf9041f96890f0f565eefc45859fbcd32d91b203215541227a4fcc3d95be2d' +
    'db0702878caa20f2da62c4ff9fe33af591ba1ec241fbe2208e0480f8b1cca167' +
    '9c096f8f5a02a33e9df445b3274ac112b43d51510135cd3f532a3379e90bb7f0' +
    'cb43717e90555bb1a80924cc69577455687cceb9b1610c05839541e87ad83d79' +
    'ef3ff24ace1934cfbe989691959d93ac48c716b672b370dd4c144ca1e3250870' +
    '7a6ef8aa29b55759b3d054c56bee1baa6f41b84b9fc3fd681a1a1528eac57814' +
    '1529836a29dda1501a49ba2455367256d2fe6f74ebb74ef9a49a94a4c6cd1dd0' +
    '9810f0e9bffa69dd8c94d226d0b2977b11a35382888961004a44c60fd602e9ff' +
    '4271287e9240ba96146515b9db9da60375aeeafeac1eeb764faebacd197df278' +
    '17c35fe4c5c802e43349d7bc95c8b40c001449d3251c1d92ff6d5c3b08c4b27c',
  ciphertext: 
    'a4ab74475a498ed725f685421f67c09a4783fe76f67bd251e1e73db8eb1452df' +
    'ad4df3c6453f7edecc7bb055dde561e2efd54d73a3d4f1f2f02eac90ba1e9b84' +
    'ded66d43aee6393524db',
};

const checks: Check[] = [
  {
    id: 'encoding',
    run: () => {
      const text = 'Raport ăâîșț € 𝄞';
      if (fromUtf8(utf8(text)) !== text) throw new Error('UTF-8 round trip is wrong');
      const everyByte = Uint8Array.from({ length: 256 }, (_, i) => i);
      if (!equalBytes(fromB64u(toB64u(everyByte)), everyByte)) throw new Error('base64url round trip is wrong');
      if (toB64u(new Uint8Array([0xfb, 0xff])) !== '-_8') throw new Error('base64url alphabet is wrong');
      const input = fromUtf8(signingInput('cq1.selftest', 'a', 1, ['b', 2]));
      if (input !== '["cq1.selftest","a",1,["b",2]]') throw new Error('signing input is wrong');
      return 'UTF-8, base64url, signing input';
    },
  },
  {
    id: 'sha256',
    run: () => {
      // FIPS 180-4, the one-block example.
      expectHex(sha256(utf8('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'SHA-256 of "abc"');
      return 'FIPS 180-4 "abc"';
    },
  },
  {
    id: 'x25519',
    run: () => {
      // RFC 7748, section 6.1.
      const aliceSecret = fromHex('77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a');
      const bobSecret = fromHex('5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb');
      const alicePublic = '8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a';
      const bobPublic = 'de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f';
      const shared = '4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742';
      expectHex(x25519PublicKey(aliceSecret), alicePublic, "Alice's public key");
      expectHex(x25519PublicKey(bobSecret), bobPublic, "Bob's public key");
      expectHex(x25519SharedSecret(aliceSecret, fromHex(bobPublic)), shared, "the shared secret on Alice's side");
      expectHex(x25519SharedSecret(bobSecret, fromHex(alicePublic)), shared, "the shared secret on Bob's side");
      return 'RFC 7748 section 6.1';
    },
  },
  {
    id: 'ed25519',
    run: () => {
      // RFC 8032, section 7.1, test 1: the empty message.
      const secretKey = fromHex('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60');
      const publicKey = 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
      const signature =
        'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155' +
        '5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b';
      const empty = new Uint8Array(0);
      expectHex(signingPublicKey(secretKey), publicKey, 'the public key');
      expectHex(sign(empty, secretKey), signature, 'the signature');
      if (!verify(fromHex(signature), empty, fromHex(publicKey))) throw new Error('a valid signature was refused');
      if (verify(fromHex(signature), utf8('x'), fromHex(publicKey))) throw new Error('a signature was accepted for another message');
      return 'RFC 8032 section 7.1, test 1';
    },
  },
  {
    id: 'hkdf',
    run: () => {
      // RFC 5869, appendix A.1.
      const secret = new Uint8Array(22).fill(0x0b);
      const salt = fromHex('000102030405060708090a0b0c');
      const info = fromHex('f0f1f2f3f4f5f6f7f8f9');
      const expected = '3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865';
      expectHex(hkdfSha256(secret, salt, info, 42), expected, 'the output key');
      return 'RFC 5869 appendix A.1';
    },
  },
  {
    id: 'aes-gcm',
    run: () => {
      // The expected bytes were computed with OpenSSL, an implementation independent of this one.
      const key = Uint8Array.from({ length: 32 }, (_, i) => i);
      const nonce = fromHex('a0a1a2a3a4a5a6a7a8a9aaab');
      const associatedData = utf8('["cq1.selftest"]');
      const plaintext = utf8('{"type":"create","title":"Raport"}');
      const expected =
        '9d3a085435ae20854006f5b6660ea5fc5c8e2d79e6db274ea62c74e70fc40775' + 'f00bb04f16b792a9873f154c133ff3b4e26c';
      const sealed = encrypt(key, nonce, plaintext, associatedData);
      expectHex(sealed, expected, 'the ciphertext');
      if (!equalBytes(decrypt(key, nonce, sealed, associatedData), plaintext)) throw new Error('decryption is wrong');
      const changed = sealed.slice();
      changed[3] ^= 1;
      expectFailure(() => decrypt(key, nonce, changed, associatedData), 'a changed ciphertext');
      expectFailure(() => decrypt(key, nonce, sealed, utf8('["cq1.other"]')), 'other associated data');
      return 'AES-256-GCM against OpenSSL, changes detected';
    },
  },
  {
    id: 'hpke',
    run: async () => {
      // RFC 9180 test vectors: base mode, DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, AES-256-GCM, sequence 0.
      // The application wraps keys with the same KDF and AEAD and another KEM, the hybrid checked below.
      // This check is for HPKE itself: its key schedule and its sealing give the answers of the RFC on this device.
      const classic = new CipherSuite(KEM_DHKEM_X25519_HKDF_SHA256, KDF_HKDF_SHA256, AEAD_AES_256_GCM);
      const recipientSecret = fromHex('497b4502664cfea5d5af0b39934dac72242a74f8480451e1aee7d6a53320333d');
      const recipientPublic = '430f4b9859665145a6b1ba274024487bd66f03a2dd577d7753c68d7d7d00c00c';
      const encapsulated = fromHex('6c93e09869df3402d7bf231bf540fadd35cd56be14f97178f0954db94b7fc256');
      const info = fromHex('4f6465206f6e2061204772656369616e2055726e');
      const associatedData = fromHex('436f756e742d30');
      const ciphertext = fromHex(
        'e5d84cd531cfb583096e7cfa9641bd3079cf3a91cda813c52deb5f512be9931980a41de125a925cdad859d5b7a',
      );
      expectHex(x25519PublicKey(recipientSecret), recipientPublic, "the recipient's public key");
      const privateKey = await classic.DeserializePrivateKey(recipientSecret, false);
      const plaintext = await classic.Open(privateKey, encapsulated, ciphertext, { info, aad: associatedData });
      if (fromUtf8(plaintext) !== 'Beauty is truth, truth beauty') throw new Error('the opened text is wrong');
      return 'RFC 9180 vector, suite 0x0020 0x0001 0x0002';
    },
  },
  {
    id: 'hybrid',
    run: async () => {
      // The suite of this vector is the one that wraps task keys, and the check goes through the same functions as a wrap.
      const pair = await deriveBoxKeyPair(fromHex(HYBRID_VECTOR.keyingMaterial));
      expectHex(pair.secretKey, HYBRID_VECTOR.secretKey, "the recipient's secret key");
      expectHex(sha256(pair.publicKey), HYBRID_VECTOR.publicKeySha256, "the recipient's public key");
      const encapsulated = fromHex(HYBRID_VECTOR.encapsulated);
      const ciphertext = fromHex(HYBRID_VECTOR.ciphertext);
      // In this draft the info and the plaintext are the hexadecimal text of the strings of RFC 9180, taken as characters.
      const info = utf8('4f6465206f6e2061204772656369616e2055726e');
      const associatedData = utf8('Count-0');
      const plaintext = await hpkeOpen(pair.secretKey, encapsulated, ciphertext, info, associatedData);
      if (fromUtf8(plaintext) !== '4265617574792069732074727574682c20747275746820626561757479') throw new Error('the opened text is wrong');
      // One changed byte in the ML-KEM-768 ciphertext, then one in the X25519 public key that follows it.
      for (const at of [500, 1100]) {
        const changed = encapsulated.slice();
        changed[at] ^= 1;
        await expectRejection(() => hpkeOpen(pair.secretKey, changed, ciphertext, info, associatedData), 'a changed encapsulation');
      }
      return 'draft-ietf-hpke-pq-05 A.5, suite 0x647a 0x0001 0x0003';
    },
  },
  {
    id: 'random',
    run: () =>
      withoutMathRandom(() => {
        const first = randomBytes(32);
        const second = randomBytes(32);
        if (equalBytes(first, second)) throw new Error('two draws are equal');
        if (first.every((byte) => byte === 0) || second.every((byte) => byte === 0)) throw new Error('a draw is all zero');
        return 'two draws of 32 bytes differ, Math.random untouched';
      }),
  },
  {
    id: 'keys',
    run: () =>
      withoutMathRandom(async () => {
        const times: string[] = [];
        const timed = async <T>(name: string, action: () => T | Promise<T>): Promise<T> => {
          const start = clock();
          const result = await action();
          times.push(`${name} ${Math.round(clock() - start)} ms`);
          return result;
        };

        const signing = await timed('new keys', () => newSigningKeyPair());
        const box = await timed('new hybrid keys', () => newBoxKeyPair());
        if (box.publicKey.length !== BOX_PUBLIC_BYTES || box.secretKey.length !== 32) throw new Error('the hybrid keys have the wrong length');
        const message = signingInput('cq1.selftest', 'task', 0);
        const signature = await timed('sign', () => sign(message, signing.secretKey));
        if (!(await timed('verify', () => verify(signature, message, signing.publicKey)))) throw new Error('own signature was refused');
        if (verify(signature, signingInput('cq1.selftest', 'task', 1), signing.publicKey)) throw new Error('a signature was accepted for another message');

        const taskKey = randomBytes(32);
        const info = signingInput('cq1.wrap', 'task', 'recipient');
        const wrap = await timed('wrap', () => wrapKey(box.publicKey, taskKey, info));
        if (wrap.length !== WRAP_BYTES) throw new Error('the wrap has the wrong length');
        if (!equalBytes(await timed('unwrap', () => unwrapKey(box.secretKey, wrap, info)), taskKey)) throw new Error('the unwrapped key is wrong');
        await expectRejection(() => unwrapKey(box.secretKey, wrap, signingInput('cq1.wrap', 'other task', 'recipient')), 'a wrap presented for another task');
        const other = await newBoxKeyPair();
        await expectRejection(() => unwrapKey(other.secretKey, wrap, info), 'a wrap opened with another key');
        return times.join(', ');
      }),
  },
];

/** Runs every check and reports each one, whether it passed or not. */
export async function runSelfTest(): Promise<SelfTestResult[]> {
  const results: SelfTestResult[] = [];
  for (const check of checks) {
    const start = clock();
    try {
      const detail = await check.run();
      results.push({ id: check.id, ok: true, ms: Math.round(clock() - start), detail });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      results.push({ id: check.id, ok: false, ms: Math.round(clock() - start), detail });
    }
  }
  return results;
}
