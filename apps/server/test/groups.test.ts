import assert from 'node:assert/strict';
import test from 'node:test';

import { GroupList, isAccountValid, randomBytes, signRoster, toB64u, whyRosterInvalid } from '@cq/protocol';
import type { Roster, SignedRoster } from '@cq/protocol';

import { auditEntries } from '../src/db.ts';
import { bearer, register, signedRoster, startTestServer } from './helpers.ts';
import type { Device, TestServer } from './helpers.ts';

type Answer = { statusCode: number; json: () => { error: { code: string } } };

/** The status and the code of a refusal. */
async function refusal(answer: Promise<Answer>): Promise<[number, string]> {
  const response = await answer;
  return [response.statusCode, response.json().error.code];
}

function sendTo(server: TestServer) {
  const headers = (from?: Device) => (from ? bearer(from.token) : {});
  return {
    create: (payload: object, from?: Device) => server.app.inject({ method: 'POST', url: '/v1/groups', headers: headers(from), payload }),
    replace: (id: string, payload: object, from?: Device) => server.app.inject({ method: 'PUT', url: `/v1/groups/${id}/roster`, headers: headers(from), payload }),
    list: async (from: Device) => GroupList.parse((await server.app.inject({ method: 'GET', url: '/v1/groups', headers: headers(from) })).json()),
  };
}

/** What the database holds for a group: the signed roster put together again from its two columns, the other columns, and the member rows. */
function stored(server: TestServer, groupId: string) {
  const row = server.db.prepare('SELECT * FROM "group" WHERE id = ?').get(groupId) as { leader_id: string; version: number; roster: string; roster_sig: Buffer };
  const members = server.db.prepare('SELECT account_id, role FROM group_member WHERE group_id = ? ORDER BY account_id').all(groupId) as { account_id: string; role: string }[];
  return {
    signed: `{"roster":${row.roster},"sig":"${toB64u(row.roster_sig)}"}`,
    leader: row.leader_id,
    version: row.version,
    members: members.map((member) => [member.account_id, member.role]),
  };
}

/** A roster with one more member, in the order a roster keeps. Whoever makes it still has to sign it. */
function withMember(roster: Roster, id: string): Roster {
  return { ...roster, members: [...roster.members, [id, 'member'] as [string, 'member']].sort(([a], [b]) => (a < b ? -1 : 1)) };
}

test('a leader creates a group, and every account lists it with the key bundles of its members', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana', 'Ana Pop');
    const bogdan = await register(server.app, 'bogdan', 'Bogdan Ionescu');
    const carla = await register(server.app, 'carla', 'Carla Stan');
    const dan = await register(server.app, 'dan', 'Dan Radu');
    const { create, list } = sendTo(server);
    const signed = signedRoster(ana, [bogdan.id, carla.id]);

    const created = await create(signed, ana);
    assert.equal(created.statusCode, 201);
    assert.deepEqual(created.json(), { groupId: signed.roster.groupId, version: 1 });

    // The directory of groups is open to every account: the leader, a member, and Dan, who is in no group.
    for (const device of [ana, carla, dan]) {
      const answer = await list(device);
      assert.deepEqual(answer.groups, [signed]);
      assert.deepEqual(answer.accounts.map((account) => account.id).sort(), [ana.id, bogdan.id, carla.id].sort());
      assert.ok(answer.accounts.every(isAccountValid));
      // What a device does with a roster it receives: it checks it against the key of the leader.
      const leader = answer.accounts.find((account) => account.id === answer.groups[0].roster.leader);
      assert.equal(whyRosterInvalid(answer.groups[0], leader?.signPub ?? ''), null);
    }

    // A second group, led by a member of the first. The groups come in the order they were created,
    // and Bogdan, whom both rosters name, comes once among the key bundles.
    const other = signedRoster(bogdan, [dan.id]);
    assert.equal((await create(other, bogdan)).statusCode, 201);
    const both = await list(carla);
    assert.deepEqual(both.groups, [signed, other]);
    assert.deepEqual(both.accounts.map((account) => account.id).sort(), [ana.id, bogdan.id, carla.id, dan.id].sort());

    assert.deepEqual(await refusal(server.app.inject({ method: 'GET', url: '/v1/groups' })), [401, 'unauthorized']);
  } finally {
    await server.close();
  }
});

test('a second version replaces the first, the member rows follow, and what is stored is byte for byte what the leader sent', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const carla = await register(server.app, 'carla');
    const dan = await register(server.app, 'dan');
    const { list } = sendTo(server);
    // The body of each request is written out here, so that the bytes that were sent can be compared with the ones that are stored.
    const send = (method: 'POST' | 'PUT', url: string, body: string) =>
      server.app.inject({ method, url, headers: { ...bearer(ana.token), 'content-type': 'application/json' }, payload: body });

    const first = signedRoster(ana, [bogdan.id, carla.id]);
    const id = first.roster.groupId;
    assert.equal((await send('POST', '/v1/groups', JSON.stringify(first))).statusCode, 201);
    assert.deepEqual(stored(server, id), { signed: JSON.stringify(first), leader: ana.id, version: 1, members: first.roster.members });

    // Carla leaves and Dan joins.
    const second = signedRoster(ana, [bogdan.id, dan.id], 2, first.roster.salt);
    const replaced = await send('PUT', `/v1/groups/${id}/roster`, JSON.stringify(second));
    assert.equal(replaced.statusCode, 200);
    assert.deepEqual(replaced.json(), { groupId: id, version: 2 });
    assert.deepEqual(stored(server, id), { signed: JSON.stringify(second), leader: ana.id, version: 2, members: second.roster.members });
    assert.equal(second.roster.members.some(([member]) => member === carla.id), false);

    // The list holds the group once, in its new version, with the key bundles of the accounts it names now.
    const answer = await list(carla);
    assert.deepEqual(answer.groups, [second]);
    assert.deepEqual(answer.accounts.map((account) => account.id).sort(), [ana.id, bogdan.id, dan.id].sort());
  } finally {
    await server.close();
  }
});

test('a new group is refused without a session, from another account than its leader, unsigned, in a later version, with an unknown member, and twice', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const { create, list } = sendTo(server);
    const signed = signedRoster(ana, [bogdan.id]);

    assert.deepEqual(await refusal(create(signed)), [401, 'unauthorized']);
    // Bogdan sends the roster of a group that Ana leads.
    assert.deepEqual(await refusal(create(signed, bogdan)), [403, 'not_leader']);
    // A name changed after the leader signed, and a salt that does not give the id of the group.
    assert.deepEqual(await refusal(create({ roster: { ...signed.roster, name: 'Another name' }, sig: signed.sig }, ana)), [422, 'invalid_signature']);
    assert.deepEqual(await refusal(create({ roster: { ...signed.roster, salt: toB64u(randomBytes(16)) }, sig: signed.sig }, ana)), [422, 'invalid_signature']);
    assert.deepEqual(await refusal(create(signedRoster(ana, [bogdan.id], 2), ana)), [422, 'invalid_input']);
    assert.deepEqual(await refusal(create(signedRoster(ana, [bogdan.id, toB64u(randomBytes(16))]), ana)), [422, 'unknown_member']);
    // None of these left anything behind.
    assert.deepEqual((await list(ana)).groups, []);

    assert.equal((await create(signed, ana)).statusCode, 201);
    // The same roster again, and another first roster for the same id.
    assert.deepEqual(await refusal(create(signed, ana)), [409, 'group_exists']);
    assert.deepEqual(await refusal(create(signedRoster(ana, [], 1, signed.roster.salt), ana)), [409, 'group_exists']);
    assert.deepEqual((await list(ana)).groups, [signed]);
    assert.deepEqual(stored(server, signed.roster.groupId).members, signed.roster.members);
  } finally {
    await server.close();
  }
});

test('a next roster is refused without a session, at the address of another group, for no group, from another account than the leader, unsigned, with an unknown member, and in any version but the next', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const carla = await register(server.app, 'carla');
    const { create, replace, list } = sendTo(server);
    const first = signedRoster(ana, [bogdan.id]);
    const id = first.roster.groupId;
    const { salt } = first.roster;
    assert.equal((await create(first, ana)).statusCode, 201);
    const next = signedRoster(ana, [bogdan.id, carla.id], 2, salt);

    assert.deepEqual(await refusal(replace(id, next)), [401, 'unauthorized']);
    // A roster that Ana signed for another group of hers, sent to the address of this one. That group was never created.
    const other = signedRoster(ana, [bogdan.id], 2);
    assert.deepEqual(await refusal(replace(id, other, ana)), [422, 'invalid_input']);
    assert.deepEqual(await refusal(replace(other.roster.groupId, other, ana)), [404, 'not_found']);
    assert.deepEqual(await refusal(replace(id, next, bogdan)), [403, 'not_leader']);
    assert.deepEqual(await refusal(replace(id, { roster: { ...next.roster, name: 'Another name' }, sig: next.sig }, ana)), [422, 'invalid_signature']);
    assert.deepEqual(await refusal(replace(id, signedRoster(ana, [toB64u(randomBytes(16))], 2, salt), ana)), [422, 'unknown_member']);
    // The stored version again, and a version that skips one.
    assert.deepEqual(await refusal(replace(id, first, ana)), [409, 'stale_version']);
    assert.deepEqual(await refusal(replace(id, signedRoster(ana, [bogdan.id, carla.id], 3, salt), ana)), [409, 'stale_version']);
    // None of these changed the group.
    assert.deepEqual((await list(ana)).groups, [first]);
    assert.deepEqual(stored(server, id).members, first.roster.members);

    assert.equal((await replace(id, next, ana)).statusCode, 200);
    // Sent once more, the roster is the stored version and no longer the next one.
    assert.deepEqual(await refusal(replace(id, next, ana)), [409, 'stale_version']);
    assert.deepEqual((await list(ana)).groups, [next]);
  } finally {
    await server.close();
  }
});

test('a roster signed by a member who is not the leader is refused, although the member has a session', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const dan = await register(server.app, 'dan');
    const { create, replace, list } = sendTo(server);
    const first = signedRoster(ana, [bogdan.id]);
    const id = first.roster.groupId;
    assert.equal((await create(first, ana)).statusCode, 201);

    // Bogdan adds Dan. The roster has to name Ana as the leader, because the id of the group comes from her, so all that is his is the signature.
    const byBogdan = signRoster({ ...withMember(first.roster, dan.id), version: 2 }, bogdan.signing.secretKey);
    assert.equal(byBogdan.roster.groupId, id);
    assert.deepEqual(await refusal(replace(id, byBogdan, bogdan)), [403, 'not_leader']);
    // Sent with a session of Ana, as from a stolen token, it is refused for its signature.
    assert.deepEqual(await refusal(replace(id, byBogdan, ana)), [422, 'invalid_signature']);

    // Bogdan names himself the leader. The roster he can sign then belongs to another group id, and under the id of this group it is refused.
    const members = first.roster.members.map(([member]): [string, 'leader' | 'member'] => [member, member === bogdan.id ? 'leader' : 'member']);
    const takeover = signRoster({ ...first.roster, version: 2, leader: bogdan.id, members }, bogdan.signing.secretKey);
    assert.notEqual(takeover.roster.groupId, id);
    const underThisId: SignedRoster = { roster: { ...takeover.roster, groupId: id }, sig: takeover.sig };
    assert.deepEqual(await refusal(replace(id, underThisId, bogdan)), [403, 'not_leader']);
    assert.deepEqual(await refusal(replace(id, underThisId, ana)), [422, 'invalid_signature']);

    // A new group in the name of Ana is refused in the same two ways.
    const inHerName = signRoster({ ...first.roster, salt: toB64u(randomBytes(16)) }, bogdan.signing.secretKey);
    assert.deepEqual(await refusal(create(inHerName, bogdan)), [403, 'not_leader']);
    assert.deepEqual(await refusal(create(inHerName, ana)), [422, 'invalid_signature']);

    assert.deepEqual((await list(dan)).groups, [first]);
    assert.deepEqual(stored(server, id).members, first.roster.members);
  } finally {
    await server.close();
  }
});

test('creating a group and replacing its roster each leave one entry in the audit log, accepted or refused', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const { create, replace, list } = sendTo(server);
    const first = signedRoster(ana, [bogdan.id]);
    const second = signedRoster(ana, [], 2, first.roster.salt);
    const id = first.roster.groupId;

    assert.equal((await create(first)).statusCode, 401);
    assert.equal((await create(first, bogdan)).statusCode, 403);
    assert.equal((await create(first, ana)).statusCode, 201);
    assert.equal((await create(first, ana)).statusCode, 409);
    // A body that fails validation, with a text that is no group id where the id belongs.
    assert.equal((await create({ roster: { ...first.roster, groupId: 'not-a-group-id' }, sig: first.sig }, ana)).statusCode, 422);

    assert.equal((await replace(id, second)).statusCode, 401);
    assert.equal((await replace(id, second, bogdan)).statusCode, 403);
    assert.equal((await replace(id, second, ana)).statusCode, 200);
    assert.equal((await replace(id, second, ana)).statusCode, 409);
    assert.equal((await replace('not-a-group-id', second, ana)).statusCode, 422);

    // Reading the groups leaves no entry.
    await list(ana);

    // After the entries of the two registrations. What stands where a group id belongs is recorded only when it has the form of one.
    const entries = auditEntries(server.db).map(({ action, account_id, target, outcome }) => ({ action, account: account_id, target, outcome }));
    assert.deepEqual(entries.slice(2), [
      { action: 'group.create', account: null, target: id, outcome: 'unauthorized' },
      { action: 'group.create', account: bogdan.id, target: id, outcome: 'not_leader' },
      { action: 'group.create', account: ana.id, target: id, outcome: 'ok' },
      { action: 'group.create', account: ana.id, target: id, outcome: 'group_exists' },
      { action: 'group.create', account: ana.id, target: null, outcome: 'invalid_input' },
      { action: 'group.update', account: null, target: id, outcome: 'unauthorized' },
      { action: 'group.update', account: bogdan.id, target: id, outcome: 'not_leader' },
      { action: 'group.update', account: ana.id, target: id, outcome: 'ok' },
      { action: 'group.update', account: ana.id, target: id, outcome: 'stale_version' },
      { action: 'group.update', account: ana.id, target: null, outcome: 'invalid_input' },
    ]);
  } finally {
    await server.close();
  }
});

test('a member added in the database, by someone without the key of the leader, is served in a roster that no longer verifies', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const carla = await register(server.app, 'carla');
    const dan = await register(server.app, 'dan');
    const { create, list } = sendTo(server);
    const signed = signedRoster(ana, [bogdan.id, carla.id]);
    const id = signed.roster.groupId;
    assert.equal((await create(signed, ana)).statusCode, 201);

    // What "node scripts/attack.ts add-member dan" does: Dan joins the stored roster and the member rows,
    // the version grows by one, and the signature stays the one that Ana made for the roster without him.
    const forged = { ...withMember(signed.roster, dan.id), version: 2 };
    server.db.prepare('UPDATE "group" SET version = ?, roster = ? WHERE id = ?').run(forged.version, JSON.stringify(forged), id);
    server.db.prepare('INSERT INTO group_member (group_id, account_id, role) VALUES (?, ?, ?)').run(id, dan.id, 'member');

    // The server serves what it stores. Every device finds that the leader did not sign it.
    const answer = await list(carla);
    assert.deepEqual(answer.groups, [{ roster: forged, sig: signed.sig }]);
    assert.ok(answer.accounts.some((account) => account.id === dan.id));
    const leader = answer.accounts.find((account) => account.id === forged.leader);
    assert.ok(leader && isAccountValid(leader));
    assert.equal(whyRosterInvalid(answer.groups[0], leader.signPub), 'bad_signature');
  } finally {
    await server.close();
  }
});

test('a browser is told that it may send the request that replaces a roster', async () => {
  const server = await startTestServer();
  try {
    // Before a request that is not a GET, a HEAD or a POST, a browser asks the server which methods a page of
    // another origin may use, and it does not send the request when the answer leaves its method out.
    const asked = await server.app.inject({
      method: 'OPTIONS',
      url: `/v1/groups/${'A'.repeat(22)}/roster`,
      headers: { origin: 'http://localhost:8081', 'access-control-request-method': 'PUT', 'access-control-request-headers': 'authorization,content-type' },
    });
    assert.equal(asked.statusCode, 204);
    assert.equal(asked.headers['access-control-allow-origin'], 'http://localhost:8081');
    assert.ok(String(asked.headers['access-control-allow-methods']).split(', ').includes('PUT'));
  } finally {
    await server.close();
  }
});
