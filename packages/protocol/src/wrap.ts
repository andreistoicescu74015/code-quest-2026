// Wrapping a key for one recipient with HPKE in base mode (RFC 9180).
// The suite is the hybrid KEM MLKEM768-X25519, HKDF-SHA256 and ChaCha20Poly1305: KEM 0x647a,
// KDF 0x0001, AEAD 0x0003. It is one of the suites that the Internet-Draft which adds post-quantum
// KEMs to HPKE, draft-ietf-hpke-pq-05, publishes test vectors for (its Appendix A.5), and the
// self-test opens that published ciphertext with the suite below.
//
// The KEM joins X25519 with ML-KEM-768 (FIPS 203), a mechanism built on lattices that is expected
// to hold against a quantum computer. A wrapped key stays secret as long as one of the two holds.
// So someone who copies the stored wraps today and has such a computer later still cannot open
// them, and a flaw found in the younger ML-KEM would leave the strength of X25519 in place.
//
// The hpke package runs on WebCrypto by default, which the phone does not have.
// @panva/hpke-noble gives it the same algorithms built on the @noble libraries.

import { AEAD_ChaCha20Poly1305, KDF_HKDF_SHA256, KEM_MLKEM768_X25519 } from '@panva/hpke-noble';
import { CipherSuite } from 'hpke';

import type { KeyPair } from './crypto.ts';
import { concat } from './encoding.ts';

const suite = new CipherSuite(KEM_MLKEM768_X25519, KDF_HKDF_SHA256, AEAD_ChaCha20Poly1305);

/** The public key that keys are wrapped for: 1184 bytes of ML-KEM-768 followed by 32 of X25519. */
export const BOX_PUBLIC_BYTES = 1216;

/** What HPKE sends along with every wrap: an ML-KEM-768 ciphertext of 1088 bytes and a fresh X25519 public key of 32. */
const ENCAPSULATED_BYTES = 1120;

/** A wrapped 32-byte key: the encapsulated part, 32 bytes of ciphertext and a 16-byte tag. */
export const WRAP_BYTES = ENCAPSULATED_BYTES + 32 + 16;

/**
 * A new key pair of the hybrid KEM, the one that task keys are wrapped for.
 * The secret key is a 32-byte seed. Both halves of the key are derived from it at every use.
 */
export async function newBoxKeyPair(): Promise<KeyPair> {
  const pair = await suite.GenerateKeyPair(true);
  return { secretKey: await suite.SerializePrivateKey(pair.privateKey), publicKey: await suite.SerializePublicKey(pair.publicKey) };
}

/**
 * Wraps a key so that only the holder of the recipient's secret key can unwrap it.
 * `info` ties the wrap to its purpose: a wrap made for one task and one account opens for no other.
 */
export async function wrapKey(recipientPublicKey: Uint8Array, key: Uint8Array, info: Uint8Array): Promise<Uint8Array> {
  const publicKey = await suite.DeserializePublicKey(recipientPublicKey);
  const { encapsulatedSecret, ciphertext } = await suite.Seal(publicKey, key, { info });
  return concat(encapsulatedSecret, ciphertext);
}

/** Throws when the wrap was made for another key or another purpose, or when anything in it was changed. */
export async function unwrapKey(secretKey: Uint8Array, wrap: Uint8Array, info: Uint8Array): Promise<Uint8Array> {
  if (wrap.length <= ENCAPSULATED_BYTES) throw new Error('wrap is too short');
  return hpkeOpen(secretKey, wrap.subarray(0, ENCAPSULATED_BYTES), wrap.subarray(ENCAPSULATED_BYTES), info);
}

// The two functions below are what the self-test needs to follow a published test vector through this suite.

/** HPKE single-shot open. Throws when anything does not match. */
export async function hpkeOpen(
  secretKey: Uint8Array,
  encapsulated: Uint8Array,
  ciphertext: Uint8Array,
  info: Uint8Array,
  associatedData?: Uint8Array,
): Promise<Uint8Array> {
  const privateKey = await suite.DeserializePrivateKey(secretKey, false);
  return suite.Open(privateKey, encapsulated, ciphertext, { info, aad: associatedData });
}

/** The key pair that HPKE derives from given keying material. A test vector starts from one. */
export async function deriveBoxKeyPair(keyingMaterial: Uint8Array): Promise<KeyPair> {
  const pair = await suite.DeriveKeyPair(keyingMaterial, true);
  return { secretKey: await suite.SerializePrivateKey(pair.privateKey), publicKey: await suite.SerializePublicKey(pair.publicKey) };
}
