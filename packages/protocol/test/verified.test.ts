// What a device has verified stays: a server cannot take it back or swap it by what it sends later.

import assert from 'node:assert/strict';
import test from 'node:test';

import { scenario } from './scenario.ts';

/** Makes a state and everything in it read-only, so that a change in place throws. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(frozen);
  }
  return value;
}

test('an answer that sends the whole history again adds only what the device has not read', () => {
  const s = scenario();
  s.handOver(s.x, s.y);
  s.handOver(s.y, s.z);
  const held = s.read();
  s.complete(s.z, 'Gata.');

  // The three events the device holds come again, with one new event after them.
  assert.deepEqual(s.readWith(held, s.events), s.read());
  // Nothing new at all: the state is the same.
  assert.deepEqual(s.readWith(s.read(), s.events), s.read());
  assert.deepEqual(s.readWith(s.read(), []), s.read());
});

test('a shorter history cannot take a verified completion back', () => {
  const s = scenario();
  s.handOver(s.x, s.y);
  s.complete(s.y);
  const held = s.read();
  assert.equal(held.status, 'completed');

  // The server sends the task again from its first event and leaves the completion out.
  const after = s.readWith(held, s.events.slice(0, 2));
  assert.deepEqual(after, held);
  assert.equal(after.status, 'completed');
  assert.equal(after.damage, null);
});

test('another event at the last verified position is a conflict, and the verified state is kept', () => {
  const s = scenario();
  s.handOver(s.x, s.y);
  s.complete(s.y);
  const held = s.read();

  // Y, with a modified client, also signed a hand-over for the position of its completion, and the server now shows that one.
  s.events.length = 2;
  s.handOver(s.y, s.z);
  const after = s.readWith(held, s.events);

  assert.deepEqual(after.damage, { seq: 2, reason: 'conflict' });
  assert.equal(after.status, 'completed');
  assert.deepEqual(after.history, held.history);
  assert.equal(after.participants.includes(s.z.id), false);
  // The same event sent alone, as the continuation of a synchronization, is caught as well.
  assert.deepEqual(s.readWith(held, s.events.slice(2)).damage, { seq: 2, reason: 'conflict' });
  // From there on nothing is read for this task.
  assert.equal(s.readWith(after, s.events), after);
});

test('reading on leaves the state it started from untouched', () => {
  const s = scenario();
  let view = s.read();
  const steps = [() => s.handOver(s.x, s.y), () => s.handOver(s.y, s.z), () => s.handOver(s.z, s.x), () => s.complete(s.z), () => s.handOver(s.y, s.t)];
  for (const step of steps) {
    step();
    // A frozen state throws at the first attempt to change it or one of its lists in place.
    view = s.readOn(frozen(view));
    assert.deepEqual(view, s.read());
  }
});
