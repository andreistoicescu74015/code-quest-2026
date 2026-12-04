import assert from 'node:assert/strict';
import test from 'node:test';

import { accountIdOf, eventHash, newSigningKeyPair, NO_PREVIOUS_EVENT, randomBytes, readTask, sealEvent, toB64u, whyNotHandOver } from '../src/index.ts';
import type { Body, Envelope, KeyPair } from '../src/index.ts';

type Person = { id: string; signing: KeyPair; signPub: string };

function person(): Person {
  const signing = newSigningKeyPair();
  return { id: accountIdOf(signing.publicKey), signing, signPub: toB64u(signing.publicKey) };
}

/** A task with a few people around it, and a way to append events to it one after another. */
function scenario() {
  const people = { x: person(), y: person(), z: person(), t: person(), u: person(), v: person(), stranger: person() };
  const keys = new Map(Object.values(people).map((one) => [one.id, one.signPub]));
  const taskId = toB64u(randomBytes(16));
  const taskKey = randomBytes(32);
  const events: Envelope[] = [];
  let time = 1_796_390_000_000;

  const append = (author: Person, recipients: string[], body: Body): void => {
    const prev = events.length === 0 ? NO_PREVIOUS_EVENT : eventHash(events[events.length - 1]);
    events.push(sealEvent({ taskId, seq: events.length, prev, author: author.id, createdAt: time++, recipients }, body, taskKey, author.signing.secretKey));
  };
  const handOver = (from: Person, to: Person): void => append(from, [to.id], { type: 'handover', target: { kind: 'account', id: to.id } });
  const read = () => readTask(taskId, events, taskKey, (id) => keys.get(id));

  append(people.x, [people.x.id], { type: 'create', title: 'Raportul trimestrial', description: '', deadline: 1_796_500_000_000 });
  return { ...people, append, handOver, read };
}

test('the example from the brief: X assigns to Y, Y delegates to Z and to T', () => {
  const s = scenario();
  s.handOver(s.x, s.y);
  s.handOver(s.y, s.z);
  s.handOver(s.y, s.t);
  const view = s.read();

  assert.equal(view.damage, null);
  assert.equal(view.status, 'assigned');
  assert.deepEqual(view.participants, [s.x.id, s.y.id, s.z.id, s.t.id]);
  assert.deepEqual(view.handovers.map((handover) => handover.kind), ['assignment', 'delegation', 'delegation']);
  // The assignment made by the creator is not one of the 3.
  assert.equal(view.delegationsUsed, 2);
  // The task is now with the two accounts at the ends of the chain.
  assert.deepEqual(view.holders, [s.z.id, s.t.id]);
  assert.ok(view.history.every((item) => item.rejected === null));
});

test('the fourth delegation is rejected, on any branch, and gives nobody a place in the chain', () => {
  const s = scenario();
  s.handOver(s.x, s.y); // the assignment
  s.handOver(s.y, s.z); // 1
  s.handOver(s.z, s.t); // 2
  s.handOver(s.x, s.u); // 3: a later hand-over by the creator counts as a delegation
  s.handOver(s.t, s.v); // 4
  const view = s.read();

  assert.equal(view.delegationsUsed, 3);
  assert.equal(view.history[5].rejected, 'limit_reached');
  assert.equal(view.participants.includes(s.v.id), false);
  // The rejected hand-over stays visible, with the account that received the key through it.
  assert.deepEqual(view.handovers[4].recipients, [s.v.id]);
  assert.equal(view.handovers[4].rejected, 'limit_reached');
  assert.equal(view.damage, null);
});

test('an account cannot receive a task it already has', () => {
  const s = scenario();
  s.handOver(s.x, s.y);
  s.handOver(s.y, s.z);
  s.handOver(s.z, s.y); // back to someone who received it
  s.handOver(s.z, s.x); // back to the creator
  s.handOver(s.y, s.y); // to oneself
  const view = s.read();
  assert.deepEqual(view.history.slice(3).map((item) => item.rejected), ['already_participant', 'already_participant', 'already_participant']);
  assert.equal(view.delegationsUsed, 1);
  assert.deepEqual(view.participants, [s.x.id, s.y.id, s.z.id]);
});

test('only a participant hands a task over, and a rejected recipient is not a participant', () => {
  const s = scenario();
  s.handOver(s.stranger, s.y); // by someone who was never given the task
  s.handOver(s.x, s.y);
  s.handOver(s.y, s.z);
  s.handOver(s.z, s.t);
  s.handOver(s.t, s.u);
  s.handOver(s.u, s.v); // over the limit
  s.handOver(s.v, s.stranger); // by the recipient of the rejected hand-over
  const view = s.read();
  assert.equal(view.history[1].rejected, 'not_a_participant');
  assert.equal(view.history[6].rejected, 'limit_reached');
  assert.equal(view.history[7].rejected, 'not_a_participant');
  assert.equal(view.handovers[1].kind, 'assignment');
});

test('a hand-over gives the key to the account it names, and to nobody else', () => {
  const s = scenario();
  s.append(s.x, [s.y.id, s.z.id], { type: 'handover', target: { kind: 'account', id: s.y.id } });
  s.append(s.x, [s.z.id], { type: 'handover', target: { kind: 'account', id: s.y.id } });
  s.append(s.x, [], { type: 'handover', target: { kind: 'account', id: s.y.id } });
  const view = s.read();
  assert.deepEqual(view.history.slice(1).map((item) => item.rejected), ['wrong_recipients', 'wrong_recipients', 'no_recipients']);
  assert.equal(view.status, 'created');
  assert.deepEqual(view.participants, [s.x.id]);
});

test('the interface can ask in advance why a hand-over would be refused', () => {
  const s = scenario();
  assert.equal(whyNotHandOver(s.read(), s.x.id, [s.y.id]), null);
  assert.equal(whyNotHandOver(s.read(), s.y.id, [s.z.id]), 'not_a_participant');
  s.handOver(s.x, s.y);
  s.handOver(s.y, s.z);
  s.handOver(s.z, s.t);
  assert.equal(whyNotHandOver(s.read(), s.t.id, [s.x.id]), 'already_participant');
  assert.equal(whyNotHandOver(s.read(), s.t.id, [s.u.id]), null);
  s.handOver(s.t, s.u);
  assert.equal(whyNotHandOver(s.read(), s.u.id, [s.v.id]), 'limit_reached');
});

test('before any hand-over the creator holds the task', () => {
  const s = scenario();
  const view = s.read();
  assert.deepEqual(view.holders, [s.x.id]);
  assert.equal(view.status, 'created');
  assert.equal(view.delegationsUsed, 0);
});
