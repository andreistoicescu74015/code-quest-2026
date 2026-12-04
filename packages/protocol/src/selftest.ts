// A self-test that runs wherever the application runs: the phone, the browser and Node.
// It checks the cryptography against published test vectors, so that a device whose
// JavaScript engine computes something different is caught before any key is made on it.

import {
  boxPublicKey,
  decrypt,
  encrypt,
  hkdfSha256,
  newBoxKeyPair,
  newSigningKeyPair,
  randomBytes,
  sha256,
  sign,
  signingPublicKey,
  verify,
  x25519SharedSecret,
} from './crypto.ts';
import { equalBytes, fromB64u, fromHex, fromUtf8, signingInput, toB64u, toHex, utf8 } from './encoding.ts';
import { hpkeOpen, unwrapKey, wrapKey, WRAP_BYTES } from './wrap.ts';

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
      expectHex(boxPublicKey(aliceSecret), alicePublic, "Alice's public key");
      expectHex(boxPublicKey(bobSecret), bobPublic, "Bob's public key");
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
      const recipientSecret = fromHex('497b4502664cfea5d5af0b39934dac72242a74f8480451e1aee7d6a53320333d');
      const recipientPublic = '430f4b9859665145a6b1ba274024487bd66f03a2dd577d7753c68d7d7d00c00c';
      const encapsulated = fromHex('6c93e09869df3402d7bf231bf540fadd35cd56be14f97178f0954db94b7fc256');
      const info = fromHex('4f6465206f6e2061204772656369616e2055726e');
      const associatedData = fromHex('436f756e742d30');
      const ciphertext = fromHex(
        'e5d84cd531cfb583096e7cfa9641bd3079cf3a91cda813c52deb5f512be9931980a41de125a925cdad859d5b7a',
      );
      expectHex(boxPublicKey(recipientSecret), recipientPublic, "the recipient's public key");
      const plaintext = await hpkeOpen(recipientSecret, encapsulated, ciphertext, info, associatedData);
      if (fromUtf8(plaintext) !== 'Beauty is truth, truth beauty') throw new Error('the opened text is wrong');
      return 'RFC 9180 vector, suite 0x0020 0x0001 0x0002';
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
        const box = newBoxKeyPair();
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
        await expectRejection(() => unwrapKey(newBoxKeyPair().secretKey, wrap, info), 'a wrap opened with another key');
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
