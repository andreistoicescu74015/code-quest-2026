// The JavaScript engine of the phone has no crypto.getRandomValues, and the cryptographic
// libraries stop with an error without it. expo-crypto's getRandomValues calls the secure
// generator of the operating system and has no fallback.
//
// Do not replace it with getRandomBytes from the same module, or with the
// expo-standard-web-crypto package: both can fall back to Math.random without saying so.

import { getRandomValues } from 'expo-crypto';

const scope = globalThis as { crypto?: { getRandomValues?: unknown } };

if (typeof scope.crypto?.getRandomValues !== 'function') {
  scope.crypto = { ...scope.crypto, getRandomValues };
}
