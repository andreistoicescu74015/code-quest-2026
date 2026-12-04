// The cryptographic primitives of the application, each behind one small function.
// They come from the @noble libraries, which are plain JavaScript, so the same code
// runs on the phone, in the browser, on the server and in the tests.

import { gcm } from '@noble/ciphers/aes.js';
import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 as nobleSha256 } from '@noble/hashes/sha2.js';
import { randomBytes as nobleRandomBytes } from '@noble/hashes/utils.js';

export const KEY_BYTES = 32;
export const NONCE_BYTES = 12;

export type KeyPair = { secretKey: Uint8Array; publicKey: Uint8Array };

/** Bytes from the secure generator of the platform. It throws when the platform has none. */
export function randomBytes(length: number): Uint8Array {
  return nobleRandomBytes(length);
}

export function sha256(data: Uint8Array): Uint8Array {
  return nobleSha256(data);
}

export function hkdfSha256(secret: Uint8Array, salt: Uint8Array | undefined, info: Uint8Array, length: number): Uint8Array {
  return hkdf(nobleSha256, secret, salt, info, length);
}

/** AES-256-GCM. The result is the ciphertext followed by its 16-byte tag. */
export function encrypt(key: Uint8Array, nonce: Uint8Array, plaintext: Uint8Array, associatedData: Uint8Array): Uint8Array {
  return gcm(key, nonce, associatedData).encrypt(plaintext);
}

/** Throws when the key, the nonce, the associated data or a single bit of the ciphertext is wrong. */
export function decrypt(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array, associatedData: Uint8Array): Uint8Array {
  return gcm(key, nonce, associatedData).decrypt(sealed);
}

/** A new Ed25519 pair. The secret key is the 32-byte seed. */
export function newSigningKeyPair(): KeyPair {
  const secretKey = randomBytes(KEY_BYTES);
  return { secretKey, publicKey: ed25519.getPublicKey(secretKey) };
}

export function signingPublicKey(secretKey: Uint8Array): Uint8Array {
  return ed25519.getPublicKey(secretKey);
}

export function sign(message: Uint8Array, secretKey: Uint8Array): Uint8Array {
  return ed25519.sign(message, secretKey);
}

/** Strict verification, as RFC 8032 defines it. A malformed signature or key is simply not valid. */
export function verify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean {
  try {
    return ed25519.verify(signature, message, publicKey, { zip215: false });
  } catch {
    return false;
  }
}

/** A new X25519 pair, the one that task keys are wrapped for. */
export function newBoxKeyPair(): KeyPair {
  const secretKey = randomBytes(KEY_BYTES);
  return { secretKey, publicKey: x25519.getPublicKey(secretKey) };
}

export function boxPublicKey(secretKey: Uint8Array): Uint8Array {
  return x25519.getPublicKey(secretKey);
}

export function x25519SharedSecret(secretKey: Uint8Array, publicKey: Uint8Array): Uint8Array {
  return x25519.getSharedSecret(secretKey, publicKey);
}
