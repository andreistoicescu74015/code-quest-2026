import assert from 'node:assert/strict';
import test from 'node:test';

import { runSelfTest } from '../src/index.ts';

test('every check of the self-test passes', async () => {
  const results = await runSelfTest();
  assert.equal(results.length, 9);
  for (const result of results) assert.ok(result.ok, `${result.id}: ${result.detail}`);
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
  const real = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
  try {
    const results = await runSelfTest();
    const failed = results.filter((result) => !result.ok).map((result) => result.id);
    // The curve code also draws random bytes while it works, so those checks fail as well.
    // What matters is that nothing that needs the generator passes without it.
    assert.ok(failed.includes('random'), 'the random check has to fail');
    assert.ok(failed.includes('keys'), 'the key check has to fail');
  } finally {
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: real });
  }
});
