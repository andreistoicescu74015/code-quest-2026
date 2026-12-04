import assert from 'node:assert/strict';
import test from 'node:test';

import { eventHash, randomBytes, recipientsInGroup, signRoster, toB64u } from '../src/index.ts';
import type { SignedRoster } from '../src/index.ts';
import { scenario } from './scenario.ts';
import type { Person } from './scenario.ts';

/** A group led by its first member. */
function groupOf(leader: Person, ...others: Person[]): SignedRoster {
  return signRoster(
    { salt: toB64u(randomBytes(16)), version: 1, leader: leader.id, name: 'QA team', members: [[leader.id, 'leader'], ...others.map((one): [string, 'member'] => [one.id, 'member'])] },
    leader.signing.secretKey,
  );
}

/** The hand-over that an honest client writes for a group: the key goes to the members who do not take part yet. */
function toGroup(s: ReturnType<typeof scenario>, from: Person, group: SignedRoster, recipients = recipientsInGroup(s.read(), group.roster)): void {
  s.append(from, recipients, { type: 'handover', target: { kind: 'group', id: group.roster.groupId, roster: group } });
}

test('a hand-over to a group gives the task to each of its members and counts as one delegation', () => {
  const s = scenario();
  const group = groupOf(s.t, s.z, s.u);
  s.handOver(s.x, s.y);
  toGroup(s, s.y, group);
  const view = s.read();

  assert.equal(view.history[2].rejected, null);
  assert.deepEqual([...view.participants].sort(), [s.x.id, s.y.id, s.t.id, s.z.id, s.u.id].sort());
  assert.deepEqual([...view.holders].sort(), [s.t.id, s.z.id, s.u.id].sort());
  assert.equal(view.delegationsUsed, 1);
  // The chain keeps the group as the target, with the roster that was used, and the members as the accounts that received the key.
  const handover = view.handovers[1];
  assert.equal(handover.target.kind, 'group');
  assert.equal(handover.target.id, group.roster.groupId);
  assert.deepEqual(handover.recipients, [s.t.id, s.z.id, s.u.id].sort());
  assert.equal(handover.kind, 'delegation');
});

test('a creator can assign a task to a group, and a member can hand it on', () => {
  const s = scenario();
  const group = groupOf(s.y, s.z);
  toGroup(s, s.x, group);
  s.handOver(s.z, s.t);
  const view = s.read();
  assert.deepEqual(view.handovers.map((handover) => [handover.kind, handover.rejected]), [['assignment', null], ['delegation', null]]);
  assert.equal(view.delegationsUsed, 1);
  assert.deepEqual([...view.holders].sort(), [s.y.id, s.t.id].sort());
});

test('members who already take part are left out, and the rest receive the task', () => {
  const s = scenario();
  const group = groupOf(s.t, s.y, s.z);
  s.handOver(s.x, s.y);
  // Y is a member and already has the task: the key goes to T and Z alone.
  assert.deepEqual(recipientsInGroup(s.read(), group.roster), [s.t.id, s.z.id].sort());
  toGroup(s, s.y, group);
  assert.equal(s.read().history[2].rejected, null);

  // Naming Y again among the recipients, or leaving a member out, breaks the rule.
  const again = scenario();
  const other = groupOf(again.t, again.y, again.z);
  again.handOver(again.x, again.y);
  toGroup(again, again.y, other, [again.t.id, again.y.id, again.z.id]);
  toGroup(again, again.y, other, [again.t.id]);
  assert.deepEqual(again.read().history.slice(2).map((item) => item.rejected), ['already_participant', 'wrong_recipients']);
  assert.deepEqual(again.read().participants, [again.x.id, again.y.id]);
});

test('an account slipped in next to the members does not get a place in the task', () => {
  const s = scenario();
  const group = groupOf(s.t, s.z);
  s.handOver(s.x, s.y);
  toGroup(s, s.y, group, [s.t.id, s.z.id, s.stranger.id]);
  const view = s.read();
  assert.equal(view.history[2].rejected, 'wrong_recipients');
  assert.equal(view.participants.includes(s.stranger.id), false);
  assert.equal(view.delegationsUsed, 0);
  // The rejected hand-over stays in the chain, with the accounts that received the key through it.
  assert.equal(view.handovers[1].rejected, 'wrong_recipients');
  assert.equal(view.handovers[1].recipients.includes(s.stranger.id), true);
});

test('a roster that the leader of the group did not sign is rejected', () => {
  const s = scenario();
  const real = groupOf(s.t, s.z);
  s.handOver(s.x, s.y);

  // The stranger adds itself to the group and signs the roster with its own key.
  const forged = signRoster({ ...real.roster, version: 2, members: [...real.roster.members, [s.stranger.id, 'member']] }, s.stranger.signing.secretKey);
  toGroup(s, s.y, forged, [s.stranger.id, s.t.id, s.z.id].sort());
  // A real roster, presented under the id of another group.
  s.append(s.y, recipientsInGroup(s.read(), real.roster), { type: 'handover', target: { kind: 'group', id: groupOf(s.u).roster.groupId, roster: real } });
  const view = s.read();
  assert.deepEqual(view.history.slice(2).map((item) => item.rejected), ['bad_roster', 'bad_roster']);
  assert.deepEqual(view.participants, [s.x.id, s.y.id]);

  // The real one is accepted afterwards: the two rejected hand-overs used no delegation.
  toGroup(s, s.y, real);
  assert.equal(s.read().history[4].rejected, null);
  assert.equal(s.read().delegationsUsed, 1);
});

test('a group whose members all take part already has nobody left to give the task to', () => {
  const s = scenario();
  const group = groupOf(s.y, s.x);
  s.handOver(s.x, s.y);
  toGroup(s, s.y, group);
  assert.equal(s.read().history[2].rejected, 'no_recipients');
});

test('a hand-over to a group is one of the 3 delegations, and the fourth is rejected like any other', () => {
  const s = scenario();
  s.handOver(s.x, s.y);
  toGroup(s, s.y, groupOf(s.z, s.t)); // 1
  s.handOver(s.z, s.u); // 2
  s.handOver(s.t, s.v); // 3
  toGroup(s, s.u, groupOf(s.stranger)); // 4
  const view = s.read();
  assert.equal(view.delegationsUsed, 3);
  assert.equal(view.history[5].rejected, 'limit_reached');
  assert.equal(view.participants.includes(s.stranger.id), false);
});

test('a hand-over to a group whose leader has no verified key is not judged: reading stops before it', () => {
  const s = scenario();
  const group = groupOf(s.t, s.z);
  toGroup(s, s.x, group);
  // The leader T takes no other part in the task: the member Z completes it.
  s.complete(s.z, 'Done.');
  const valid = s.read();
  assert.deepEqual(valid.history.map((item) => item.rejected), [null, null, null]);

  // The device holds no verified key bundle for the leader: a server left it out, or sent one that does not verify.
  s.keys.delete(s.t.id);
  const held = s.read();
  assert.deepEqual(held.damage, { seq: 1, reason: 'unknown_leader' });
  assert.deepEqual(held.head, { seq: 0, hash: eventHash(s.events[0]) });
  // Nothing is said about the hand-over or about what follows it: no rejection is recorded against their authors.
  assert.deepEqual(held.history.map((item) => item.rejected), [null]);
  assert.deepEqual(held.handovers, []);

  // With the key, the same events read from the first one give the state every other device computes.
  s.keys.set(s.t.id, s.t.signPub);
  assert.deepEqual(s.read(), valid);
  // Reading on from the held state adds nothing, as after any damage: only a reading from the first event recovers.
  assert.deepEqual(s.readWith(held, s.events), held);
});
