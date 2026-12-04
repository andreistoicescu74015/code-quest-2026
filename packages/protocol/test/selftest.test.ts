import assert from 'node:assert/strict';
import test from 'node:test';

import { newBoxKeyPair, randomBytes, runSelfTest, signingInput, wrapKey } from '../src/index.ts';

test('every check of the self-test passes', async () => {
  const results = await runSelfTest();
  assert.equal(results.length, 10);
  for (const result of results) assert.ok(result.ok, `${result.id}: ${result.detail}`);
  // The check of the suite that wraps task keys names the published vector it opened.
  assert.match(results.find((result) => result.id === 'hybrid')?.detail ?? '', /draft-ietf-hpke-pq-05 A\.5/);
});

test('the self-test also passes without WebCrypto, as on the phone', async () => {
  const real = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: { getRandomValues: <T extends ArrayBufferView>(array: T): T => real.getRandomValues(array as never) as T },
  });
  try {
    assert.equal(typeof globalThis.crypto.subtle, 'undefined');
    for (const result of await runSelfTest()) assert.ok(result.ok, `${result.id}: ${result.detail}`);
  } finally {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: real });
  }
});

test('the self-test fails when the secure random generator is missing', async () => {
  // With the generator, a hybrid key pair is made and a key is wrapped for it. The same two calls are repeated without it below.
  const box = await newBoxKeyPair();
  const taskKey = randomBytes(32);
  const info = signingInput('cq1.wrap', 'task', 'recipient');
  await wrapKey(box.publicKey, taskKey, info);

  const real = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
  try {
    const results = await runSelfTest();
    const failed = results.filter((result) => !result.ok).map((result) => result.id);
    // The curve code also draws random bytes while it works, so those checks fail as well.
    // What matters is that nothing that needs the generator passes without it.
    assert.ok(failed.includes('random'), 'the random check has to fail');
    assert.ok(failed.includes('keys'), 'the key check has to fail');
    // The key check stops at its first step, the signing keys, and never reaches the hybrid keys or the wrap.
    // Those two draw their random bytes at another call, inside the HPKE library, so each is tried here on its own.
    await assert.rejects(newBoxKeyPair());
    await assert.rejects(wrapKey(box.publicKey, taskKey, info));
  } finally {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: real });
  }
});
