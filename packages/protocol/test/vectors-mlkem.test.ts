// ML-KEM-768 against the vectors that NIST publishes for its standard, FIPS 203.
// ML-KEM-768 is the half of the key wrap that is expected to hold against a quantum computer. The
// application never calls it on its own: the hybrid KEM of src/wrap.ts is built on `ml_kem768` of
// @noble/post-quantum, and that is the object these vectors are run through.
//
// The vectors are the ML-KEM-768 groups of two sets of ACVP-Server, the server with which NIST
// validates implementations of its algorithms: ML-KEM-keyGen-FIPS203 and ML-KEM-encapDecap-FIPS203.
// They are in vectors/acvp, and vectors/README.md says where they came from. prompt.json holds the
// inputs and expectedResults.json the answers.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { shake256 } from '@noble/hashes/sha3.js';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';

import { concat, fromHex, toHex } from '../src/index.ts';

type Case = { tcId: number; d: string; z: string; ek: string; dk: string; m: string; c: string; k: string; testPassed: boolean };
type Group = { tgId: number; function?: string; tests: Case[] };

/** The groups of one set: each input of prompt.json joined with its answer in expectedResults.json. */
function load(set: string): Group[] {
  const read = (name: string): { testGroups: Group[] } => JSON.parse(readFileSync(new URL(`./vectors/acvp/${set}/${name}`, import.meta.url), 'utf8'));
  const answers = read('expectedResults.json').testGroups;
  return read('prompt.json').testGroups.map((group) => {
    const answered = answers.find((other) => other.tgId === group.tgId);
    return { ...group, tests: group.tests.map((input) => ({ ...input, ...answered?.tests.find((answer) => answer.tcId === input.tcId) })) };
  });
}

// NIST writes hexadecimal in capitals.
const hex = (text: string): Uint8Array => fromHex(text.toLowerCase());
const same = (actual: Uint8Array, expected: string, what: string): void => assert.equal(toHex(actual), expected.toLowerCase(), what);

function casesOf(name: string, expected: number): Case[] {
  const group = load('ML-KEM-encapDecap-FIPS203').find((one) => one.function === name);
  assert.equal(group?.tests.length, expected);
  return group?.tests ?? [];
}

function accepts(action: () => unknown): boolean {
  try {
    action();
    return true;
  } catch {
    return false;
  }
}

test('ML-KEM-768 key generation: the 25 cases of ML-KEM-keyGen-FIPS203', (t) => {
  const groups = load('ML-KEM-keyGen-FIPS203');
  assert.equal(groups.length, 1);
  assert.equal(groups[0].tests.length, 25);
  for (const c of groups[0].tests) {
    // The seed of the library is the two random values of the standard, d followed by z.
    const keys = ml_kem768.keygen(concat(hex(c.d), hex(c.z)));
    same(keys.publicKey, c.ek, `case ${c.tcId}, the encapsulation key`);
    same(keys.secretKey, c.dk, `case ${c.tcId}, the decapsulation key`);
  }
  t.diagnostic('25 cases: 25 gave the published encapsulation key and decapsulation key');
});

test('ML-KEM-768 encapsulation: the 25 cases of ML-KEM-encapDecap-FIPS203', (t) => {
  for (const c of casesOf('encapsulation', 25)) {
    // m is the random value that an encapsulation draws. With it fixed, the result is fixed.
    const made = ml_kem768.encapsulate(hex(c.ek), hex(c.m));
    same(made.cipherText, c.c, `case ${c.tcId}, the ciphertext`);
    same(made.sharedSecret, c.k, `case ${c.tcId}, the shared secret`);
  }
  t.diagnostic('25 cases: 25 gave the published ciphertext and shared secret');
});

test('ML-KEM-768 decapsulation: the 10 cases of ML-KEM-encapDecap-FIPS203, 5 of them with a changed ciphertext', (t) => {
  let rejected = 0;
  for (const c of casesOf('decapsulation', 10)) {
    const [ciphertext, secretKey] = [hex(c.c), hex(c.dk)];
    same(ml_kem768.decapsulate(ciphertext, secretKey), c.k, `case ${c.tcId}`);
    // ML-KEM does not report a ciphertext that was changed. It returns a secret that the sender does
    // not have: SHAKE256 over z, the last 32 bytes of the decapsulation key, and the ciphertext
    // (FIPS 203, algorithm 18). Counting the answers of that form shows how many cases are of this kind.
    const z = secretKey.subarray(secretKey.length - 32);
    if (toHex(shake256(concat(z, ciphertext), { dkLen: 32 })) === c.k.toLowerCase()) rejected++;
  }
  assert.equal(rejected, 5);
  t.diagnostic('10 cases: 10 gave the published secret, which for the 5 changed ciphertexts is the rejection value of the standard');
});

test('ML-KEM-768 refuses the malformed keys of ML-KEM-encapDecap-FIPS203: 10 encapsulation keys and 10 decapsulation keys', (t) => {
  const refused = { encapsulationKeys: 0, decapsulationKeys: 0 };
  // FIPS 203, section 7.2: an encapsulation key that holds a number outside the range of the field is
  // refused. This is the public key that a server hands out, so a hostile server could send such a key.
  for (const c of casesOf('encapsulationKeyCheck', 10)) {
    const accepted = accepts(() => ml_kem768.encapsulate(hex(c.ek)));
    assert.equal(accepted, c.testPassed, `case ${c.tcId}`);
    if (!accepted) refused.encapsulationKeys++;
  }
  // FIPS 203, section 7.3: a decapsulation key whose stored hash of the encapsulation key is wrong is refused.
  for (const c of casesOf('decapsulationKeyCheck', 10)) {
    const accepted = accepts(() => ml_kem768.decapsulate(new Uint8Array(1088), hex(c.dk)));
    assert.equal(accepted, c.testPassed, `case ${c.tcId}`);
    if (!accepted) refused.decapsulationKeys++;
  }
  assert.deepEqual(refused, { encapsulationKeys: 5, decapsulationKeys: 5 });
  t.diagnostic('20 cases: 5 malformed encapsulation keys and 5 malformed decapsulation keys refused, the 10 well-formed ones accepted');
});
