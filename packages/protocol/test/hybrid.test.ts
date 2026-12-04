// A second opinion on the hybrid KEM that wraps task keys. The application computes it in JavaScript,
// with the @noble libraries. Here the same KEM is put together from the primitives of OpenSSL, which
// Node is built with: ML-KEM-768, X25519, SHAKE256 and SHA3-256, written in C by other people.
// The two have to give the same keys and the same shared secrets.
//
// How the two halves are joined (the construction known as X-Wing): SHAKE256 stretches the 32-byte
// secret key into the seed of the ML-KEM key (64 bytes) and the X25519 secret key (32 bytes), and the
// shared secret is SHA3-256 over the ML-KEM secret, the X25519 secret, the X25519 public key of the
// sender, the X25519 public key of the recipient and a label of six characters.

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import test from 'node:test';

import { KEM_MLKEM768_X25519 } from '@panva/hpke-noble';

import { BOX_PUBLIC_BYTES, newBoxKeyPair } from '../src/index.ts';

const hex = (text: string): Buffer => Buffer.from(text, 'hex');

// What stands in front of a raw key in the DER form that Node reads and writes.
const MLKEM_PUBLIC = hex('308204b2300b0609608648016503040402038204a100');
const MLKEM_SEED = hex('3054020100300b060960864801650304040204428040');
const X25519_PUBLIC = hex('302a300506032b656e032100');
const X25519_SECRET = hex('302e020100300506032b656e04220420');
const LABEL = Buffer.from('\\.//^\\', 'latin1');

const MLKEM_CIPHERTEXT_BYTES = 1088;

const publicKeyOf = (header: Buffer, raw: Uint8Array): KeyObject => crypto.createPublicKey({ key: Buffer.concat([header, raw]), format: 'der', type: 'spki' });
const privateKeyOf = (header: Buffer, raw: Uint8Array): KeyObject => crypto.createPrivateKey({ key: Buffer.concat([header, raw]), format: 'der', type: 'pkcs8' });

/** The raw public key that OpenSSL computes for a private key. */
function rawPublic(header: Buffer, privateKey: KeyObject): Buffer {
  const der = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  assert.deepEqual(der.subarray(0, header.length), header);
  return der.subarray(header.length);
}

/** The two keys of OpenSSL that a 32-byte secret key of the hybrid stands for, and the public key they give. */
function opensslKeys(secretKey: Uint8Array) {
  const stretched = crypto.createHash('shake256', { outputLength: 96 }).update(secretKey).digest();
  const mlkem = privateKeyOf(MLKEM_SEED, stretched.subarray(0, 64));
  const dh = privateKeyOf(X25519_SECRET, stretched.subarray(64));
  const dhPublic = rawPublic(X25519_PUBLIC, dh);
  return { mlkem, dh, dhPublic, publicKey: Buffer.concat([rawPublic(MLKEM_PUBLIC, mlkem), dhPublic]) };
}

const combine = (...parts: Uint8Array[]): Buffer => crypto.createHash('sha3-256').update(Buffer.concat([...parts, LABEL])).digest();

test('the public key of the hybrid is the one OpenSSL computes from the same secret key', async () => {
  for (let run = 0; run < 5; run++) {
    const pair = await newBoxKeyPair();
    const theirs = opensslKeys(pair.secretKey);
    assert.equal(theirs.publicKey.length, BOX_PUBLIC_BYTES);
    assert.deepEqual(Buffer.from(pair.publicKey), theirs.publicKey);
  }
});

test('a secret encapsulated in JavaScript is recovered with the primitives of OpenSSL, and the other way round', async () => {
  const kem = KEM_MLKEM768_X25519();
  for (let run = 0; run < 5; run++) {
    const pair = await newBoxKeyPair();
    const theirs = opensslKeys(pair.secretKey);

    // The application's KEM encapsulates for the public key, and OpenSSL opens it with its two keys.
    const made = await kem.Encap(await kem.DeserializePublicKey(pair.publicKey));
    const sent = Buffer.from(made.enc);
    const senderPublic = sent.subarray(MLKEM_CIPHERTEXT_BYTES);
    const opened = combine(
      crypto.decapsulate(theirs.mlkem, sent.subarray(0, MLKEM_CIPHERTEXT_BYTES)),
      crypto.diffieHellman({ privateKey: theirs.dh, publicKey: publicKeyOf(X25519_PUBLIC, senderPublic) }),
      senderPublic,
      theirs.dhPublic,
    );
    assert.deepEqual(opened, Buffer.from(made.shared_secret));

    // OpenSSL encapsulates for the same public key, and the application's KEM opens it with the 32-byte secret key.
    const lattice = crypto.encapsulate(publicKeyOf(MLKEM_PUBLIC, pair.publicKey.subarray(0, BOX_PUBLIC_BYTES - 32)));
    const fresh = crypto.generateKeyPairSync('x25519');
    const freshPublic = rawPublic(X25519_PUBLIC, fresh.privateKey);
    const theirSecret = combine(
      lattice.sharedKey,
      crypto.diffieHellman({ privateKey: fresh.privateKey, publicKey: publicKeyOf(X25519_PUBLIC, theirs.dhPublic) }),
      freshPublic,
      theirs.dhPublic,
    );
    const mine = await kem.Decap(Buffer.concat([lattice.ciphertext, freshPublic]), await kem.DeserializePrivateKey(pair.secretKey, false), undefined);
    assert.deepEqual(Buffer.from(mine), theirSecret);
  }
});

test('the two halves are both needed: with either one replaced, the secret is another', async () => {
  const kem = KEM_MLKEM768_X25519();
  const pair = await newBoxKeyPair();
  const theirs = opensslKeys(pair.secretKey);
  const made = await kem.Encap(await kem.DeserializePublicKey(pair.publicKey));
  const sent = Buffer.from(made.enc);
  const senderPublic = sent.subarray(MLKEM_CIPHERTEXT_BYTES);
  const latticeSecret = crypto.decapsulate(theirs.mlkem, sent.subarray(0, MLKEM_CIPHERTEXT_BYTES));
  const curveSecret = crypto.diffieHellman({ privateKey: theirs.dh, publicKey: publicKeyOf(X25519_PUBLIC, senderPublic) });

  // What an attacker would compute after breaking X25519 alone, or ML-KEM alone: the right half and a guess for the other.
  const guess = crypto.randomBytes(32);
  assert.notDeepEqual(combine(guess, curveSecret, senderPublic, theirs.dhPublic), Buffer.from(made.shared_secret));
  assert.notDeepEqual(combine(latticeSecret, guess, senderPublic, theirs.dhPublic), Buffer.from(made.shared_secret));
  assert.deepEqual(combine(latticeSecret, curveSecret, senderPublic, theirs.dhPublic), Buffer.from(made.shared_secret));
});
