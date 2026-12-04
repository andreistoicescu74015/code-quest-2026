import assert from 'node:assert/strict';
import test from 'node:test';

import { NO_PREVIOUS_EVENT, whyNotComplete, whyNotHandOver } from '../src/index.ts';
import { scenario } from './scenario.ts';

test('a participant completes the task, with a note, and the chain stays as it was', () => {
  const s = scenario();
  s.handOver(s.x, s.y);
  s.handOver(s.y, s.t);
  s.complete(s.t, 'Trimis clientului.');
  const view = s.read();

  assert.equal(view.status, 'completed');
  assert.deepEqual(view.completion, { seq: 3, by: s.t.id, at: view.history[3].createdAt, note: 'Trimis clientului.' });
  assert.equal(view.history[3].rejected, null);
  assert.deepEqual(view.participants, [s.x.id, s.y.id, s.t.id]);
  assert.deepEqual(view.holders, [s.t.id]);
  assert.equal(view.delegationsUsed, 1);
  assert.equal(view.damage, null);
});

test('any participant can complete, also the creator of a task that was never assigned', () => {
  const s = scenario();
  s.complete(s.x);
  const view = s.read();
  assert.equal(view.status, 'completed');
  assert.equal(view.completion?.note, '');

  const other = scenario();
  other.handOver(other.x, other.y);
  other.complete(other.x); // the creator, after handing the task over
  assert.equal(other.read().completion?.by, other.x.id);
});

test('a completed task takes no hand-over and no second completion', () => {
  const s = scenario();
  s.handOver(s.x, s.y);
  s.complete(s.y);
  s.handOver(s.y, s.z);
  s.complete(s.x, 'Încă o dată.');
  const view = s.read();

  assert.deepEqual(view.history.slice(3).map((item) => item.rejected), ['already_completed', 'already_completed']);
  assert.equal(view.completion?.by, s.y.id);
  assert.equal(view.participants.includes(s.z.id), false);
  assert.equal(view.handovers[1].rejected, 'already_completed');
  assert.equal(whyNotHandOver(view, s.y.id, [s.u.id]), 'already_completed');
  assert.equal(whyNotComplete(view, s.x.id), 'already_completed');
});

test('a completion by an account outside the task, or one that names recipients, is rejected', () => {
  const s = scenario();
  s.handOver(s.x, s.y);
  s.complete(s.stranger);
  s.append(s.y, [s.z.id], { type: 'complete' });
  const view = s.read();

  assert.deepEqual(view.history.slice(2).map((item) => item.rejected), ['not_a_participant', 'wrong_recipients']);
  assert.equal(view.status, 'assigned');
  assert.equal(view.completion, null);
  assert.equal(whyNotComplete(view, s.stranger.id), 'not_a_participant');
  assert.equal(whyNotComplete(view, s.y.id), null);
});

test('reading only the new events gives the same state as reading the whole history', () => {
  const s = scenario();
  let view = s.read();
  const steps = [() => s.handOver(s.x, s.y), () => s.handOver(s.y, s.z), () => s.handOver(s.z, s.x), () => s.handOver(s.y, s.t), () => s.complete(s.t, 'Gata.'), () => s.handOver(s.t, s.u)];
  for (const step of steps) {
    step();
    const before = view;
    view = s.readOn(view);
    assert.deepEqual(view, s.read());
    // The state that was read before is not changed in place.
    assert.equal(before.history.length, view.history.length - 1);
  }
  assert.equal(view.status, 'completed');
  assert.equal(view.history.length, 7);
});

test('new events that do not continue the verified history are damage, and reading stops for good', () => {
  const s = scenario();
  s.handOver(s.x, s.y);
  const verified = s.read();

  // With nothing new, the state is the same.
  assert.deepEqual(s.readOn(verified), verified);

  // The next event names another predecessor than the one this device verified.
  s.complete(s.y);
  s.events[2] = { ...s.events[2], prev: NO_PREVIOUS_EVENT };
  const broken = s.readOn(verified);
  assert.deepEqual(broken.damage, { seq: 2, reason: 'broken_chain' });
  assert.equal(broken.status, 'assigned');
  assert.equal(s.readOn(broken), broken);
});
