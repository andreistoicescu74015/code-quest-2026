import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv } from 'node:crypto';
import test from 'node:test';

import {
  BOX_PUBLIC_BYTES,
  decrypt,
  encrypt,
  fromB64u,
  fromUtf8,
  newBoxKeyPair,
  randomBytes,
  signingInput,
  toB64u,
  unwrapKey,
  utf8,
  wrapKey,
  WRAP_BYTES,
} from '../src/index.ts';

test('AES-256-GCM matches OpenSSL in both directions', () => {
  for (let round = 0; round < 20; round++) {
    const key = randomBytes(32);
    const nonce = randomBytes(12);
    const associatedData = randomBytes(round);
    const plaintext = randomBytes(round * 37);

    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(associatedData);
    const fromOpenSsl = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
    assert.deepEqual(Buffer.from(encrypt(key, nonce, plaintext, associatedData)), fromOpenSsl);
    assert.deepEqual(Buffer.from(decrypt(key, nonce, fromOpenSsl, associatedData)), Buffer.from(plaintext));

    const sealed = encrypt(key, nonce, plaintext, associatedData);
    const decipher = createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAAD(associatedData);
    decipher.setAuthTag(sealed.subarray(sealed.length - 16));
    const opened = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()]);
    assert.deepEqual(opened, Buffer.from(plaintext));
  }
});

test('the UTF-8 decoder agrees with the platform and refuses malformed input', () => {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (const text of ['', 'task', 'ăâîșț ĂÂÎȘȚ', '€', '𝄞 and 😀', '\u0000\u007f\u0080߿ࠀ￿']) {
    assert.equal(fromUtf8(utf8(text)), decoder.decode(utf8(text)));
  }
  const malformed = [[0x80], [0xc0, 0x80], [0xc2], [0xe0, 0x80, 0x80], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0xff]];
  for (const bytes of malformed) assert.throws(() => fromUtf8(new Uint8Array(bytes)), /invalid UTF-8/);
});

test('base64url has one spelling for each value', () => {
  for (let length = 0; length < 70; length++) {
    const bytes = randomBytes(length);
    assert.equal(toB64u(bytes), Buffer.from(bytes).toString('base64url'));
    assert.deepEqual(Buffer.from(fromB64u(toB64u(bytes))), Buffer.from(bytes));
  }
  // "QQ" is the byte 0x41. "QR" would decode to the same byte with leftover bits set.
  assert.deepEqual([...fromB64u('QQ')], [0x41]);
  assert.throws(() => fromB64u('QR'), /invalid base64url/);
  assert.throws(() => fromB64u('QQ=='), /invalid base64url/);
  assert.throws(() => fromB64u('Q'), /invalid base64url/);
});

test('a signing input holds only strings, integers and lists of these', () => {
  assert.equal(fromUtf8(signingInput('cq1.x', 'ș', 7, [['a', 'b'], 0])), '["cq1.x","ș",7,[["a","b"],0]]');
  assert.throws(() => signingInput('cq1.x', 1.5));
  assert.throws(() => signingInput('cq1.x', [Number.NaN]));
  assert.throws(() => signingInput('cq1.x', null as never));
});

test('a wrapped key opens only for its recipient and its purpose', async () => {
  const recipient = await newBoxKeyPair();
  const key = randomBytes(32);
  const info = signingInput('cq1.wrap', 'task-1', 'account-1');
  const wrap = await wrapKey(recipient.publicKey, key, info);
  assert.equal(wrap.length, WRAP_BYTES);
  assert.deepEqual(Buffer.from(await unwrapKey(recipient.secretKey, wrap, info)), Buffer.from(key));
  assert.notDeepEqual(Buffer.from(await wrapKey(recipient.publicKey, key, info)), Buffer.from(wrap));

  await assert.rejects(unwrapKey((await newBoxKeyPair()).secretKey, wrap, info));
  await assert.rejects(unwrapKey(recipient.secretKey, wrap, signingInput('cq1.wrap', 'task-2', 'account-1')));
  // One changed byte in any part of the wrap: the ML-KEM-768 ciphertext, the fresh X25519 public key,
  // the sealed key or its tag.
  for (const at of [40, 1100, 1130, WRAP_BYTES - 1]) {
    const changed = wrap.slice();
    changed[at] ^= 1;
    await assert.rejects(unwrapKey(recipient.secretKey, changed, info), `byte ${at}`);
  }
  // A wrap cut short, as one made for the X25519 suite of earlier versions would be.
  await assert.rejects(unwrapKey(recipient.secretKey, wrap.subarray(0, 80), info));
});

test('the keys of the hybrid KEM have the sizes the schemas expect, and the secret key is a 32-byte seed', async () => {
  const pair = await newBoxKeyPair();
  assert.equal(pair.publicKey.length, BOX_PUBLIC_BYTES);
  assert.equal(pair.secretKey.length, 32);
  assert.equal(WRAP_BYTES, 1168);
  assert.notDeepEqual(Buffer.from((await newBoxKeyPair()).publicKey), Buffer.from(pair.publicKey));
  // A public key of the wrong size, such as a bare X25519 key, is refused before anything is wrapped for it.
  await assert.rejects(wrapKey(pair.publicKey.subarray(0, 32), randomBytes(32), signingInput('cq1.wrap', 'task', 'account')));
});
