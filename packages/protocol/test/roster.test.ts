import assert from 'node:assert/strict';
import test from 'node:test';

import { accountIdOf, groupIdOf, membersOf, newSigningKeyPair, randomBytes, Roster, SignedRoster, signRoster, toB64u, whyRosterInvalid } from '../src/index.ts';
import type { KeyPair, RosterFields } from '../src/index.ts';

type Person = { id: string; signing: KeyPair; signPub: string };

function person(): Person {
  const signing = newSigningKeyPair();
  return { id: accountIdOf(signing.publicKey), signing, signPub: toB64u(signing.publicKey) };
}

/** A group of three, led by the first. */
function group() {
  const leader = person();
  const one = person();
  const two = person();
  const fields: RosterFields = {
    salt: toB64u(randomBytes(16)),
    version: 1,
    leader: leader.id,
    name: 'QA team',
    members: [
      [two.id, 'member'],
      [leader.id, 'leader'],
      [one.id, 'member'],
    ],
  };
  return { leader, one, two, fields, signed: signRoster(fields, leader.signing.secretKey) };
}

test('a roster signed by the leader verifies, with its members in one order', () => {
  const g = group();
  assert.equal(whyRosterInvalid(g.signed, g.leader.signPub), null);
  assert.equal(g.signed.roster.groupId, groupIdOf(g.leader.id, g.fields.salt));
  assert.deepEqual(membersOf(g.signed.roster), [g.leader.id, g.one.id, g.two.id].sort());
  // The same members in another order give the same roster and the same signed bytes.
  const again = signRoster({ ...g.fields, members: [...g.fields.members].reverse() }, g.leader.signing.secretKey);
  assert.deepEqual(again.roster, g.signed.roster);
  // What signRoster makes is what the schema accepts.
  assert.deepEqual(SignedRoster.parse(g.signed), g.signed);
});

test('the id of a group belongs to one leader and one salt', () => {
  const g = group();
  const other = person();
  assert.notEqual(groupIdOf(other.id, g.fields.salt), g.signed.roster.groupId);
  assert.notEqual(groupIdOf(g.leader.id, toB64u(randomBytes(16))), g.signed.roster.groupId);
  assert.equal(g.signed.roster.groupId.length, 22);
});

test('a roster with anything changed after it was signed is refused', () => {
  const g = group();
  const { roster, sig } = g.signed;
  const outsider = person();
  const changed = [
    { ...roster, name: 'QA team 2' },
    { ...roster, version: 2 },
    // A member added, a member removed.
    { ...roster, members: [...roster.members, [outsider.id, 'member'] as [string, 'member']].sort(([a], [b]) => (a < b ? -1 : 1)) },
    { ...roster, members: roster.members.filter(([id]) => id !== g.one.id) },
  ];
  for (const one of changed) assert.equal(whyRosterInvalid({ roster: one, sig }, g.leader.signPub), 'bad_signature');

  // A role changed. There are two roles, so the change leaves two leaders or none, and that is refused before the signature is looked at.
  const promoted = roster.members.map(([id, role]): Roster['members'][number] => [id, id === g.one.id ? 'leader' : role]);
  const demoted = roster.members.map(([id]): Roster['members'][number] => [id, 'member']);
  for (const members of [promoted, demoted]) assert.equal(whyRosterInvalid({ roster: { ...roster, members }, sig }, g.leader.signPub), 'wrong_leader');
});

test('nobody but the leader can make a roster for the group', () => {
  const g = group();
  const mallory = person();

  // Mallory signs a roster for the id of the group, with herself added, and keeps the leader's name on it.
  const members = [...g.fields.members, [mallory.id, 'member'] as [string, 'member']];
  const forged = signRoster({ ...g.fields, version: 2, members }, mallory.signing.secretKey);
  assert.equal(forged.roster.groupId, g.signed.roster.groupId);
  assert.equal(whyRosterInvalid(forged, g.leader.signPub), 'bad_signature');
  // Offering her own key as the key of the leader does not help: it is not the key the id of the leader names.
  assert.equal(whyRosterInvalid(forged, mallory.signPub), 'bad_signature');

  // Mallory names herself as the leader of that group id: the id does not come from her.
  const takeover = signRoster({ ...g.fields, leader: mallory.id, members: [[mallory.id, 'leader']] }, mallory.signing.secretKey);
  assert.equal(whyRosterInvalid({ roster: { ...takeover.roster, groupId: g.signed.roster.groupId }, sig: takeover.sig }, mallory.signPub), 'wrong_group_id');
});

test('the members are in order, each once, and the leader is the one account with that role', () => {
  const g = group();
  const key = g.leader.signing.secretKey;
  const resign = (members: RosterFields['members']) => signRoster({ ...g.fields, members }, key);

  // Out of order, or an account twice: built by hand, because signRoster sorts.
  const sorted = g.signed.roster.members;
  const unordered = { roster: { ...g.signed.roster, members: [...sorted].reverse() }, sig: g.signed.sig };
  assert.equal(whyRosterInvalid(unordered, g.leader.signPub), 'members_not_in_order');
  assert.equal(whyRosterInvalid(resign([...g.fields.members, [g.one.id, 'member']]), g.leader.signPub), 'members_not_in_order');

  // No leader among the members, two leaders, or the role on another account.
  assert.equal(whyRosterInvalid(resign([[g.one.id, 'member'], [g.two.id, 'member']]), g.leader.signPub), 'wrong_leader');
  assert.equal(whyRosterInvalid(resign([[g.leader.id, 'leader'], [g.one.id, 'leader']]), g.leader.signPub), 'wrong_leader');
  assert.equal(whyRosterInvalid(resign([[g.leader.id, 'member'], [g.one.id, 'leader']]), g.leader.signPub), 'wrong_leader');
});

test('the schema of a roster refuses what a roster cannot hold', () => {
  const g = group();
  const { roster } = g.signed;
  assert.equal(Roster.safeParse(roster).success, true);
  assert.equal(Roster.safeParse({ ...roster, members: [] }).success, false);
  assert.equal(Roster.safeParse({ ...roster, version: 0 }).success, false);
  assert.equal(Roster.safeParse({ ...roster, name: '   ' }).success, false);
  assert.equal(Roster.safeParse({ ...roster, members: [[g.leader.id, 'owner']] }).success, false);
  assert.equal(Roster.safeParse({ ...roster, extra: true }).success, false);
});
