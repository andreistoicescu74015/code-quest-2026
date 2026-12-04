import assert from 'node:assert/strict';
import test from 'node:test';

import {
  accountIdOf,
  Envelope,
  eventHash,
  fromB64u,
  isEnvelopeSigned,
  newSigningKeyPair,
  NO_PREVIOUS_EVENT,
  openEvent,
  randomBytes,
  readTask,
  sealEvent,
  toB64u,
} from '../src/index.ts';
import type { Body } from '../src/index.ts';

function person() {
  const signing = newSigningKeyPair();
  return { id: accountIdOf(signing.publicKey), signing, signPub: toB64u(signing.publicKey) };
}

const creation: Body = { type: 'create', title: 'The quarterly report', description: 'The figures of the third quarter, for the client.', deadline: 1_796_500_000_000 };

function newTask() {
  const ana = person();
  const taskId = toB64u(randomBytes(16));
  const taskKey = randomBytes(32);
  const first = sealEvent({ taskId, seq: 0, prev: NO_PREVIOUS_EVENT, author: ana.id, createdAt: 1_796_390_000_000, recipients: [ana.id] }, creation, taskKey, ana.signing.secretKey);
  const keys = new Map([[ana.id, ana.signPub]]);
  return { ana, taskId, taskKey, first, signPubOf: (id: string) => keys.get(id), keys };
}

/** Changes one byte of a base64url value. */
function flip(value: string, at = 5): string {
  const bytes = fromB64u(value);
  bytes[at] ^= 1;
  return toB64u(bytes);
}

test('a sealed event matches its schema, verifies, and opens only with the task key', () => {
  const { ana, taskKey, first } = newTask();
  assert.deepEqual(Envelope.parse(first), first);
  assert.ok(isEnvelopeSigned(first, ana.signPub));
  assert.equal(isEnvelopeSigned(first, person().signPub), false);
  assert.deepEqual(openEvent(first, taskKey), creation);
  assert.throws(() => openEvent(first, randomBytes(32)));
});

test('the size of an event hides the length of its text', () => {
  const { ana, taskId, taskKey } = newTask();
  const seal = (title: string) =>
    sealEvent({ taskId, seq: 0, prev: NO_PREVIOUS_EVENT, author: ana.id, createdAt: 1, recipients: [ana.id] }, { ...creation, title, description: '' }, taskKey, ana.signing.secretKey);
  const short = seal('a');
  const longer = seal('a much longer title than the first one');
  assert.equal(short.ciphertext.length, longer.ciphertext.length);
  assert.equal(fromB64u(short.ciphertext).length, 256 + 16);
  assert.notEqual(short.nonce, longer.nonce);
});

test('a created task is read back with its fields, its creator and its head', () => {
  const { ana, taskId, taskKey, first, signPubOf } = newTask();
  const view = readTask(taskId, [first], taskKey, signPubOf);
  assert.equal(view.damage, null);
  assert.equal(view.title, creation.title);
  assert.equal(view.description, creation.description);
  assert.equal(view.deadline, creation.deadline);
  assert.equal(view.creator, ana.id);
  assert.deepEqual(view.participants, [ana.id]);
  assert.equal(view.status, 'created');
  assert.deepEqual(view.head, { seq: 0, hash: eventHash(first) });
  assert.equal(view.history.length, 1);
});

test('a change to any part of a stored event is detected', () => {
  const { taskId, taskKey, first, signPubOf } = newTask();
  const other = person();
  const changes: [string, Partial<Envelope>, string][] = [
    ['one byte of the ciphertext', { ciphertext: flip(first.ciphertext) }, 'bad_signature'],
    ['the nonce', { nonce: flip(first.nonce) }, 'bad_signature'],
    ['the signature', { sig: flip(first.sig) }, 'bad_signature'],
    ['the time', { createdAt: first.createdAt + 1 }, 'bad_signature'],
    ['the recipients', { recipients: [other.id] }, 'bad_signature'],
    ['the author', { author: other.id }, 'unknown_author'],
    ['the position', { seq: 1 }, 'wrong_position'],
    ['the predecessor', { prev: flip(first.prev) }, 'broken_chain'],
    ['the task', { taskId: toB64u(randomBytes(16)) }, 'wrong_task'],
  ];
  for (const [what, change, reason] of changes) {
    const view = readTask(taskId, [{ ...first, ...change }], taskKey, signPubOf);
    assert.deepEqual(view.damage, { seq: 0, reason }, what);
    assert.equal(view.title, '', what);
  }
});

test('an event written by someone else under the name of the creator is detected', () => {
  const { ana, taskId, taskKey, signPubOf } = newTask();
  // The forger even knows the key of the task, but not the signing key of the creator.
  const forger = person();
  const forged = sealEvent({ taskId, seq: 0, prev: NO_PREVIOUS_EVENT, author: ana.id, createdAt: 1, recipients: [ana.id] }, { ...creation, title: 'Alt titlu' }, taskKey, forger.signing.secretKey);
  assert.deepEqual(readTask(taskId, [forged], taskKey, signPubOf).damage, { seq: 0, reason: 'bad_signature' });
});

test('a task with the wrong key, or with no first event, has no state to show', () => {
  const { taskId, first, signPubOf } = newTask();
  assert.deepEqual(readTask(taskId, [first], randomBytes(32), signPubOf).damage, { seq: 0, reason: 'unreadable' });
  assert.deepEqual(readTask(taskId, [], randomBytes(32), signPubOf).damage, { seq: 0, reason: 'unreadable' });
});

test('damage after the first event keeps the state before it', () => {
  const { ana, taskId, taskKey, first, signPubOf } = newTask();
  const second = sealEvent({ taskId, seq: 1, prev: eventHash(first), author: ana.id, createdAt: 2, recipients: [ana.id] }, creation, taskKey, ana.signing.secretKey);
  const view = readTask(taskId, [first, { ...second, ciphertext: flip(second.ciphertext) }], taskKey, signPubOf);
  assert.deepEqual(view.damage, { seq: 1, reason: 'bad_signature' });
  assert.equal(view.title, creation.title);
  assert.deepEqual(view.head, { seq: 0, hash: eventHash(first) });
});

test('a second creation is intact but breaks a rule: it is left out and reading goes on', () => {
  const { ana, taskId, taskKey, first, signPubOf } = newTask();
  const second = sealEvent({ taskId, seq: 1, prev: eventHash(first), author: ana.id, createdAt: 2, recipients: [ana.id] }, { ...creation, title: 'Alt titlu' }, taskKey, ana.signing.secretKey);
  const view = readTask(taskId, [first, second], taskKey, signPubOf);
  assert.equal(view.damage, null);
  assert.equal(view.title, creation.title);
  assert.equal(view.history[1].rejected, 'not_the_first_event');
  assert.deepEqual(view.head, { seq: 1, hash: eventHash(second) });
});
