import assert from 'node:assert/strict';
import test from 'node:test';

import { randomBytes, recipientsInGroup, signRoster, toB64u } from '../src/index.ts';
import type { SignedRoster } from '../src/index.ts';
import { scenario } from './scenario.ts';
import type { Person } from './scenario.ts';

/** A group led by its first member. */
function groupOf(leader: Person, ...others: Person[]): SignedRoster {
  return signRoster(
    { salt: toB64u(randomBytes(16)), version: 1, leader: leader.id, name: 'Echipa QA', members: [[leader.id, 'leader'], ...others.map((one): [string, 'member'] => [one.id, 'member'])] },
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
