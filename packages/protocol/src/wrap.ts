// Wrapping a key for one recipient with HPKE in base mode (RFC 9180):
// DHKEM(X25519, HKDF-SHA256), HKDF-SHA256 and AES-256-GCM.
//
// The hpke package runs on WebCrypto by default, which the phone does not have.
// @panva/hpke-noble gives it the same algorithms built on the @noble libraries.

import { AEAD_AES_256_GCM, KDF_HKDF_SHA256, KEM_DHKEM_X25519_HKDF_SHA256 } from '@panva/hpke-noble';
import { CipherSuite } from 'hpke';

import { concat } from './encoding.ts';

const suite = new CipherSuite(KEM_DHKEM_X25519_HKDF_SHA256, KDF_HKDF_SHA256, AEAD_AES_256_GCM);

/** The public half of the fresh key pair that HPKE makes for every wrap. */
const ENCAPSULATED_BYTES = 32;

/** A wrapped 32-byte key: 32 bytes of encapsulated key, 32 of ciphertext and a 16-byte tag. */
export const WRAP_BYTES = 80;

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

/**
 * Wraps a key so that only the holder of the recipient's X25519 secret key can unwrap it.
 * `info` ties the wrap to its purpose: a wrap made for one task and one account opens for no other.
 */
export async function wrapKey(recipientPublicKey: Uint8Array, key: Uint8Array, info: Uint8Array): Promise<Uint8Array> {
  const publicKey = await suite.DeserializePublicKey(recipientPublicKey);
  const { encapsulatedSecret, ciphertext } = await suite.Seal(publicKey, key, { info });
  return concat(encapsulatedSecret, ciphertext);
}

export async function unwrapKey(secretKey: Uint8Array, wrap: Uint8Array, info: Uint8Array): Promise<Uint8Array> {
  if (wrap.length <= ENCAPSULATED_BYTES) throw new Error('wrap is too short');
  return hpkeOpen(secretKey, wrap.subarray(0, ENCAPSULATED_BYTES), wrap.subarray(ENCAPSULATED_BYTES), info);
}
