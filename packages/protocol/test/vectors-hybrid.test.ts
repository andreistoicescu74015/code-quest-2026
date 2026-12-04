// The hybrid KEM that wraps task keys, MLKEM768-X25519 (the construction known as X-Wing), against
// the vectors published for it. test/hybrid.test.ts compares the same KEM with OpenSSL; this file
// compares it with the answers that the documents defining it give.
//
// Four sets, all in vectors/ (vectors/README.md says where each came from):
//   xwing/test-vectors.json         the 3 vectors of the X-Wing Internet-Draft (its Appendix C)
//   hybrid-kems/test-vectors.json   the 10 vectors of the IRTF draft on concrete hybrid KEMs (its Appendix B.2)
//   acvp/X-WING-keyGen-1.0          25 key generations from NIST's ACVP server
//   acvp/X-WING-encapDecap-1.0      25 encapsulations and 15 decapsulations from the same server
//
// Decapsulation, the step of an unwrap, goes through the KEM object that src/wrap.ts builds its suite
// from. That object takes no randomness from the caller, so key generation from a given seed and
// encapsulation from given randomness go through `ml_kem768_x25519` of @noble/post-quantum, which
// the object passes every call to.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { shake256 } from '@noble/hashes/sha3.js';
import { ml_kem768_x25519 } from '@noble/post-quantum/hybrid.js';
import { KEM_MLKEM768_X25519 } from '@panva/hpke-noble';

import { fromHex, toHex } from '../src/index.ts';

const MLKEM_CIPHERTEXT_BYTES = 1088;

function load<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`./vectors/${name}`, import.meta.url), 'utf8'));
}

// NIST writes hexadecimal in capitals, the drafts in small letters.
const hex = (text: string): Uint8Array => fromHex(text.toLowerCase());
const same = (actual: Uint8Array, expected: string, what: string): void => assert.equal(toHex(actual), expected.toLowerCase(), what);

const kem = KEM_MLKEM768_X25519();

async function decapsulate(ciphertext: Uint8Array, secretKey: Uint8Array): Promise<Uint8Array> {
  return kem.Decap(ciphertext, await kem.DeserializePrivateKey(secretKey, false), undefined);
}

type Vector = { seed: string; secretKey: string; publicKey: string; randomness: string; ciphertext: string; sharedSecret: string };

/** The three known answers of one vector: the key pair, the encapsulation and the decapsulation. */
async function knownAnswers(v: Vector, what: string): Promise<void> {
  const keys = ml_kem768_x25519.keygen(hex(v.seed));
  same(keys.publicKey, v.publicKey, `${what}, the public key`);
  same(keys.secretKey, v.secretKey, `${what}, the secret key`);
  const made = ml_kem768_x25519.encapsulate(hex(v.publicKey), hex(v.randomness));
  same(made.cipherText, v.ciphertext, `${what}, the ciphertext`);
  same(made.sharedSecret, v.sharedSecret, `${what}, the secret of the sender`);
  same(await decapsulate(hex(v.ciphertext), hex(v.secretKey)), v.sharedSecret, `${what}, the secret of the recipient`);
}

test('the hybrid KEM gives the 3 vectors of the X-Wing draft', async (t) => {
  type Published = { seed: string; sk: string; pk: string; eseed: string; ct: string; ss: string };
  const vectors = load<Published[]>('xwing/test-vectors.json');
  assert.equal(vectors.length, 3);
  for (const [i, v] of vectors.entries()) {
    await knownAnswers({ seed: v.seed, secretKey: v.sk, publicKey: v.pk, randomness: v.eseed, ciphertext: v.ct, sharedSecret: v.ss }, `vector ${i + 1}`);
  }
  t.diagnostic('3 vectors: 3 gave the published key pair, ciphertext and shared secret, and decapsulated to that secret');
});

test('the hybrid KEM gives the 10 vectors of the IRTF draft on hybrid KEMs', async (t) => {
  type Published = {
    seed: string;
    randomness: string;
    encapsulation_key: string;
    decapsulation_key: string;
    decapsulation_key_pq: string;
    decapsulation_key_t: string;
    ciphertext: string;
    shared_secret: string;
  };
  const vectors = load<{ mlkem768_x25519: Published[] }>('hybrid-kems/test-vectors.json').mlkem768_x25519;
  assert.equal(vectors.length, 10);
  for (const [i, v] of vectors.entries()) {
    await knownAnswers(
      { seed: v.seed, secretKey: v.decapsulation_key, publicKey: v.encapsulation_key, randomness: v.randomness, ciphertext: v.ciphertext, sharedSecret: v.shared_secret },
      `vector ${i + 1}`,
    );
    // This draft also prints the two keys that the 32-byte secret key stands for: SHAKE256 stretches it
    // to 96 bytes, 64 for the ML-KEM key and 32 for the X25519 key.
    const stretched = shake256(hex(v.seed), { dkLen: 96 });
    same(stretched.subarray(0, 64), v.decapsulation_key_pq, `vector ${i + 1}, the ML-KEM half of the secret key`);
    same(stretched.subarray(64), v.decapsulation_key_t, `vector ${i + 1}, the X25519 half of the secret key`);
  }
  t.diagnostic('10 vectors: 10 gave the published key pair, ciphertext and shared secret, and decapsulated to that secret');
});

type AcvpCase = { tcId: number; seed: string; pk: string; dk: string; eseed: string; ct: string; ss: string; reason: string };
type AcvpFile = { testGroups: { tgId: number; function?: string; tests: AcvpCase[] }[] };

test('the hybrid KEM gives the 25 key generations of NIST X-WING-keyGen-1.0', (t) => {
  const inputs = load<AcvpFile>('acvp/X-WING-keyGen-1.0/prompt.json').testGroups[0].tests;
  const answers = load<AcvpFile>('acvp/X-WING-keyGen-1.0/expectedResults.json').testGroups[0].tests;
  assert.equal(inputs.length, 25);
  for (const [i, input] of inputs.entries()) {
    assert.equal(answers[i].tcId, input.tcId);
    const keys = ml_kem768_x25519.keygen(hex(input.seed));
    same(keys.publicKey, answers[i].pk, `case ${input.tcId}, the public key`);
    same(keys.secretKey, answers[i].dk, `case ${input.tcId}, the secret key`);
  }
  t.diagnostic('25 cases: 25 gave the published public key and secret key');
});

// internalProjection.json is the file of the set that holds everything: the inputs, the answers, the
// secret key of every case and, for a decapsulation, whether its ciphertext was changed.
const encapDecap = load<AcvpFile>('acvp/X-WING-encapDecap-1.0/internalProjection.json').testGroups;
const encapsulations = encapDecap.find((group) => group.function === 'encapsulation')?.tests ?? [];
const decapsulations = encapDecap.find((group) => group.function === 'decapsulation')?.tests ?? [];
const untouched = decapsulations.filter((c) => c.reason === 'valid decapsulation');
const changed = decapsulations.filter((c) => c.reason !== 'valid decapsulation');

test('the hybrid KEM decapsulates the 30 valid ciphertexts of NIST X-WING-encapDecap-1.0 to the listed secrets', async (t) => {
  assert.deepEqual([encapsulations.length, untouched.length], [25, 5]);
  for (const c of [...encapsulations, ...untouched]) {
    same(ml_kem768_x25519.getPublicKey(hex(c.dk)), c.pk, `case ${c.tcId}, the public key`);
    same(await decapsulate(hex(c.ct), hex(c.dk)), c.ss, `case ${c.tcId}`);
  }
  t.diagnostic('30 cases: the ciphertexts of the 25 encapsulations and the 5 unchanged ciphertexts of the decapsulations gave the listed secret');
});

// The two tests below state a disagreement with the NIST file as it is: 35 of its 40 cases list an
// answer that this KEM does not give for the listed input. NIST published the file on 1 December 2026.
// What the tests find points at the file: the 13 vectors of the two drafts and the 55 other answers
// of NIST are the ones this KEM gives.

test('NIST X-WING-encapDecap-1.0: the 25 encapsulations cannot be reproduced from the inputs the file gives', (t) => {
  const seen = { reproduced: 0, x25519PartEqual: 0, mlkemRandomnessAllZero: 0 };
  for (const c of encapsulations) {
    // eseed is the randomness of an encapsulation: 32 bytes that go to ML-KEM, then the 32 bytes of the fresh X25519 key.
    const made = ml_kem768_x25519.encapsulate(hex(c.pk), hex(c.eseed));
    const published = hex(c.ct);
    if (toHex(made.cipherText) === toHex(published)) seen.reproduced++;
    if (toHex(made.cipherText.subarray(MLKEM_CIPHERTEXT_BYTES)) === toHex(published.subarray(MLKEM_CIPHERTEXT_BYTES))) seen.x25519PartEqual++;
    if (/^0{64}/.test(c.eseed)) seen.mlkemRandomnessAllZero++;
  }
  // In every case the half of eseed that feeds ML-KEM is 32 zero bytes, and the ML-KEM part of the
  // published ciphertext is not the one that zeros give. The X25519 part is the published one. So the
  // file's ciphertexts were made with ML-KEM randomness that the file does not carry. They are valid
  // all the same: the test above decapsulates each of them to the listed secret.
  assert.deepEqual(seen, { reproduced: 0, x25519PartEqual: 25, mlkemRandomnessAllZero: 25 });
  t.diagnostic('25 cases: 0 reproduced. The X25519 part of the ciphertext agrees in 25, and the ML-KEM randomness in the file is all zeros in 25');
});

test('NIST X-WING-encapDecap-1.0: for the 10 changed ciphertexts the file lists the secret of the ciphertext before the change', async (t) => {
  assert.equal(changed.length, 10);
  for (const c of changed) {
    // A changed ciphertext has to give another secret than the original: a change in the ML-KEM part
    // makes ML-KEM return its rejection value, and the X25519 part is itself hashed into the secret.
    const ciphertext = hex(c.ct);
    assert.notEqual(toHex(await decapsulate(ciphertext, hex(c.dk))), c.ss.toLowerCase(), `case ${c.tcId}`);
    // The change is one flipped bit, the lowest of the first byte of the part that `reason` names.
    // With that bit flipped back, the result is the listed secret.
    assert.match(c.reason, /^modified ct[MX]$/);
    ciphertext[c.reason === 'modified ctM' ? 0 : MLKEM_CIPHERTEXT_BYTES] ^= 1;
    same(await decapsulate(ciphertext, hex(c.dk)), c.ss, `case ${c.tcId}, with the change undone`);
  }
  t.diagnostic('10 cases: 0 gave the listed secret, 10 gave it once the changed bit was flipped back');
});
