import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  Account,
  AccountList,
  authKeyOf,
  eventHash,
  fromB64u,
  GroupList,
  isAccountValid,
  isClosingValid,
  makeBundle,
  newBoxKeyPair,
  newSigningKeyPair,
  NO_PREVIOUS_EVENT,
  randomBytes,
  readTask,
  sealEvent,
  signClosing,
  SyncResponse,
  toB64u,
  unwrapKey,
  whyRosterInvalid,
  wrapInfo,
} from '@cq/protocol';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../src/app.ts';
import { verifyChain } from '../src/audit.ts';
import { auditEntries, auditKey, databaseKey, masterKey, openDatabase } from '../src/db.ts';
import type { Db } from '../src/db.ts';
import { bearer, handOverRequest, login, newTaskRequest, register, signedRoster, startTestServer } from './helpers.ts';
import type { Device, TestServer } from './helpers.ts';

type Answer = { statusCode: number; json: () => { error: { code: string } } };

/** The status and the code of a refusal. */
async function refusal(answer: Promise<Answer>): Promise<[number, string]> {
  const response = await answer;
  return [response.statusCode, response.json().error.code];
}

/** What a device sends before it deletes the keys of its account: a closing statement, signed with those keys, in its own session. */
function close(app: FastifyInstance, device: Device) {
  const statement = signClosing(device.id, Date.now(), device.signing.secretKey);
  return app.inject({ method: 'POST', url: '/v1/accounts/close', headers: bearer(device.token), payload: statement });
}

/** The closing route, for a statement and a session that do not have to belong together. */
function sendTo(server: TestServer) {
  return (payload: object, from?: Device) => server.app.inject({ method: 'POST', url: '/v1/accounts/close', headers: from ? bearer(from.token) : {}, payload });
}

/** Whether the server says that an account is open or closed, to anybody who asks, with or without a session. */
async function stateOf(app: FastifyInstance, accountId: string): Promise<unknown> {
  const { state } = (await app.inject({ method: 'GET', url: `/v1/accounts/${accountId}/state` })).json();
  return { state };
}

function closingsStored(db: Db) {
  const rows = db.prepare('SELECT * FROM account_closing').all() as { account_id: string; closed_at: number; sig: Buffer }[];
  return rows.map((row) => ({ account: row.account_id, at: row.closed_at, sig: toB64u(row.sig) }));
}

function sessionsOf(db: Db, accountId: string): number {
  return (db.prepare('SELECT count(*) AS sessions FROM session WHERE account_id = ?').get(accountId) as { sessions: number }).sessions;
}

test('an account closes with a statement that its device signed, and every session it has ends at once', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana', 'Ana Pop');
    const bogdan = await register(server.app, 'bogdan');
    const me = (token: string) => server.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(token) });
    // A second session of Ana, from a login after the registration.
    const second = (await login(server.app, ana)).json().token as string;
    assert.equal((await me(second)).statusCode, 200);

    const statement = signClosing(ana.id, Date.now(), ana.signing.secretKey);
    const closed = await sendTo(server)(statement, ana);
    assert.equal(closed.statusCode, 200);
    // The answer is the account as the directory now shows it, with the statement as its mark.
    const account = Account.parse(closed.json());
    assert.equal(account.id, ana.id);
    assert.deepEqual(account.closed, { at: statement.closedAt, sig: statement.sig });
    assert.ok(isAccountValid(account));

    // Both tokens stop working with that answer. The session of another account goes on.
    assert.deepEqual(await refusal(me(ana.token)), [401, 'unauthorized']);
    assert.deepEqual(await refusal(me(second)), [401, 'unauthorized']);
    assert.equal(sessionsOf(server.db, ana.id), 0);
    assert.equal((await me(bogdan.token)).statusCode, 200);
    // A second closing has no session to come in.
    assert.deepEqual(await refusal(sendTo(server)(statement, ana)), [401, 'unauthorized']);

    // The server keeps the statement as it came, and the row of the account with its name and its keys.
    assert.deepEqual(closingsStored(server.db), [{ account: ana.id, at: statement.closedAt, sig: statement.sig }]);
    const row = server.db.prepare('SELECT username, sign_pub, box_pub FROM account WHERE id = ?').get(ana.id) as { username: string; sign_pub: Buffer; box_pub: Buffer };
    assert.equal(row.username, 'ana');
    assert.equal(toB64u(row.sign_pub), toB64u(ana.signing.publicKey));
    assert.equal(toB64u(row.box_pub), toB64u(ana.box.publicKey));
  } finally {
    await server.close();
  }
});

test('a closing is refused without a session, for another account than the one of the session, and with a statement that the account did not sign', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const send = sendTo(server);
    const now = Date.now();
    const statement = signClosing(ana.id, now, ana.signing.secretKey);

    assert.deepEqual(await refusal(send(statement)), [401, 'unauthorized']);
    assert.deepEqual(await refusal(send(statement, { ...ana, token: toB64u(randomBytes(32)) })), [401, 'unauthorized']);
    // The real statement of Ana in a session of Bogdan, and the real statement of Bogdan in a session of Ana.
    assert.deepEqual(await refusal(send(statement, bogdan)), [403, 'not_owner']);
    assert.deepEqual(await refusal(send(signClosing(bogdan.id, now, bogdan.signing.secretKey), ana)), [403, 'not_owner']);
    // A session of Ana without her private key, as from a stolen token: a statement signed with another key,
    // and her own statement with the time changed after she signed it.
    assert.deepEqual(await refusal(send(signClosing(ana.id, now, bogdan.signing.secretKey), ana)), [422, 'invalid_signature']);
    assert.deepEqual(await refusal(send({ ...statement, closedAt: now + 1 }, ana)), [422, 'invalid_signature']);
    // A body that is not a closing statement.
    assert.deepEqual(await refusal(send({ account: ana.id, closedAt: now }, ana)), [422, 'invalid_input']);
    assert.deepEqual(await refusal(send({ ...statement, reason: 'a text' }, ana)), [422, 'invalid_input']);

    // None of these closed anything: both accounts are open and their sessions go on.
    assert.deepEqual(closingsStored(server.db), []);
    for (const device of [ana, bogdan]) {
      assert.deepEqual(await stateOf(server.app, device.id), { state: 'open' });
      assert.equal((await server.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(device.token) })).statusCode, 200);
    }
  } finally {
    await server.close();
  }
});

test('a closed account is marked in every answer that holds it, the mark verifies, and what the account signed before is still served', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana', 'Ana Pop');
    const bogdan = await register(server.app, 'bogdan', 'Bogdan Ionescu');
    const get = async (url: string): Promise<unknown> => (await server.app.inject({ method: 'GET', url, headers: bearer(ana.token) })).json();

    // While his account is open, Bogdan creates a task and hands it to Ana, and Ana names him in a group.
    const task = await newTaskRequest(bogdan, 'The quarterly report');
    assert.equal((await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(bogdan.token), payload: task.payload })).statusCode, 201);
    const toAna = await handOverRequest(bogdan, task, { seq: 0, hash: eventHash(task.payload.event) }, ana);
    assert.equal((await server.app.inject({ method: 'POST', url: `/v1/tasks/${task.taskId}/events`, headers: bearer(bogdan.token), payload: toAna })).statusCode, 201);
    const roster = signedRoster(ana, [bogdan.id]);
    assert.equal((await server.app.inject({ method: 'POST', url: '/v1/groups', headers: bearer(ana.token), payload: roster })).statusCode, 201);

    const statement = signClosing(bogdan.id, Date.now(), bogdan.signing.secretKey);
    const closed = await sendTo(server)(statement, bogdan);
    assert.equal(closed.statusCode, 200);

    // The answer of the closing, a search, the whole directory, one account, a synchronization and the list of groups.
    const search = AccountList.parse(await get('/v1/accounts?search=bog')).accounts;
    const directory = AccountList.parse(await get('/v1/accounts')).accounts;
    const sync = SyncResponse.parse(await get('/v1/sync'));
    const groups = GroupList.parse(await get('/v1/groups'));
    const answers = [Account.parse(closed.json()), Account.parse(await get(`/v1/accounts/${bogdan.id}`)), ...search, ...directory, ...sync.accounts, ...groups.accounts];
    const bogdans = answers.filter((account) => account.id === bogdan.id);
    const anas = answers.filter((account) => account.id === ana.id);
    assert.equal(bogdans.length, 6);
    assert.equal(anas.length, 3);
    for (const account of bogdans) {
      assert.deepEqual(account.closed, { at: statement.closedAt, sig: statement.sig });
      // What a device does with an account it receives. A mark that the account did not sign would fail here.
      assert.ok(isAccountValid(account));
    }
    // An open account carries no mark, in the same answers.
    for (const account of anas) {
      assert.equal('closed' in account, false);
      assert.ok(isAccountValid(account));
    }

    // The events that Bogdan signed are served as before, and they verify with the key in his bundle.
    const synced = sync.tasks[0];
    const taskKey = await unwrapKey(ana.box.secretKey, fromB64u(synced.wrap ?? ''), wrapInfo(synced.taskId, ana.id));
    const view = readTask(synced.taskId, synced.events, taskKey, (id) => sync.accounts.find((account) => account.id === id)?.signPub);
    assert.equal(view.damage, null);
    assert.equal(view.title, 'The quarterly report');
    assert.equal(view.creator, bogdan.id);
    assert.deepEqual(view.holders, [ana.id]);

    // The roster that was stored before the closing is served as it was.
    assert.deepEqual(groups.groups, [roster]);
    assert.equal(whyRosterInvalid(groups.groups[0], anas[0].signPub), null);
  } finally {
    await server.close();
  }
});

test('a statement written straight into the database is served like one that came through the route, and one made without the key of the account does not verify', async () => {
  const server = await startTestServer();
  try {
    const carla = await register(server.app, 'carla');
    const dan = await register(server.app, 'dan');
    const store = (accountId: string, at: number, sig: string) =>
      server.db.prepare('INSERT INTO account_closing (account_id, closed_at, sig) VALUES (?, ?, ?)').run(accountId, at, Buffer.from(fromB64u(sig)));
    const me = async (device: Device) => Account.parse((await server.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(device.token) })).json());

    // No request leads to a session of a closed account: a closing ends every session, and a login is refused.
    // Stored without the route, the statement of Carla leaves her session open, which shows that the account
    // of a session is marked in the same place as every other account.
    const statement = signClosing(carla.id, Date.now(), carla.signing.secretKey);
    store(carla.id, statement.closedAt, statement.sig);
    const carlas = await me(carla);
    assert.deepEqual(carlas.closed, { at: statement.closedAt, sig: statement.sig });
    assert.ok(isAccountValid(carlas));

    // Someone who holds the database and not the key of Dan marks his account as closed, with a signature of their own.
    // The server serves what it stores, and every device finds that Dan did not sign it.
    const forged = signClosing(dan.id, Date.now(), newSigningKeyPair().secretKey);
    store(dan.id, forged.closedAt, forged.sig);
    const dans = await me(dan);
    assert.deepEqual(dans.closed, { at: forged.closedAt, sig: forged.sig });
    assert.equal(isAccountValid(dans), false);
  } finally {
    await server.close();
  }
});

test('a closed account cannot log in, is told so only after both proofs, and keeps its user name', async () => {
  const server = await startTestServer();
  try {
    const bogdan = await register(server.app, 'bogdan');
    assert.equal((await close(server.app, bogdan)).statusCode, 200);

    assert.deepEqual(await refusal(login(server.app, bogdan)), [403, 'account_closed']);
    // Without the password, or without the key of the device, the answer is the one that every failed login gets.
    assert.deepEqual(await refusal(login(server.app, { ...bogdan, password: 'a wrong password' })), [401, 'bad_credentials']);
    assert.deepEqual(await refusal(login(server.app, { ...bogdan, signing: newSigningKeyPair() })), [401, 'bad_credentials']);
    assert.equal(sessionsOf(server.db, bogdan.id), 0);

    // The name stays taken, for new keys as well.
    const bundle = makeBundle({ username: 'bogdan', displayName: 'Another Bogdan', kind: 'person' }, newSigningKeyPair(), await newBoxKeyPair(), Date.now());
    const again = server.app.inject({ method: 'POST', url: '/v1/auth/register', payload: { bundle, authKey: authKeyOf('bogdan', 'a good password') } });
    assert.deepEqual(await refusal(again), [409, 'username_taken']);
  } finally {
    await server.close();
  }
});

test('a wrapped key for a closed account is refused, and one for an open account still passes', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const carla = await register(server.app, 'carla');
    const create = (payload: object) => server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload });
    const append = (taskId: string, payload: object) => server.app.inject({ method: 'POST', url: `/v1/tasks/${taskId}/events`, headers: bearer(ana.token), payload });

    const task = await newTaskRequest(ana, 'A task');
    assert.equal((await create(task.payload)).statusCode, 201);
    const first = { seq: 0, hash: eventHash(task.payload.event) };
    // A second task, which Bogdan receives while his account is open.
    const held = await newTaskRequest(ana, 'A task that Bogdan was given');
    assert.equal((await create(held.payload)).statusCode, 201);
    const given = await handOverRequest(ana, held, { seq: 0, hash: eventHash(held.payload.event) }, bogdan);
    assert.equal((await append(held.taskId, given)).statusCode, 201);

    assert.equal((await close(server.app, bogdan)).statusCode, 200);

    // The hand-over brings a key wrapped for Bogdan, whose device no longer holds the key that opens it.
    const toBogdan = await handOverRequest(ana, task, first, bogdan);
    assert.deepEqual(await refusal(append(task.taskId, toBogdan)), [422, 'recipient_closed']);
    // Nothing was stored: Ana hands the task to Carla from the same position.
    assert.equal((await append(task.taskId, await handOverRequest(ana, task, first, carla))).statusCode, 201);

    // A first event that gives its task to the closed account is refused in the same way.
    const other = await newTaskRequest(ana, 'Another task');
    const forBogdan = sealEvent(
      { taskId: other.taskId, seq: 0, prev: NO_PREVIOUS_EVENT, author: ana.id, createdAt: Date.now(), recipients: [bogdan.id] },
      { type: 'create', title: 'Another task', description: '', deadline: 1 },
      other.taskKey,
      ana.signing.secretKey,
    );
    assert.deepEqual(await refusal(create({ event: forBogdan, grants: toBogdan.grants })), [422, 'recipient_closed']);

    // The refusal is about every recipient, not only about new keys. An event that names Bogdan in a task whose key he was
    // given before brings none, and it is refused all the same: a task must not come to rest with an account nobody can use.
    const again = await handOverRequest(ana, held, { seq: 1, hash: eventHash(given.event) }, bogdan);
    assert.deepEqual(await refusal(append(held.taskId, { event: again.event, grants: [] })), [422, 'recipient_closed']);
  } finally {
    await server.close();
  }
});

test('a roster that names a closed account is refused, and a roster stored before the closing stays as it is', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const carla = await register(server.app, 'carla');
    const create = (payload: object) => server.app.inject({ method: 'POST', url: '/v1/groups', headers: bearer(ana.token), payload });
    const replace = (id: string, payload: object) => server.app.inject({ method: 'PUT', url: `/v1/groups/${id}/roster`, headers: bearer(ana.token), payload });
    const list = async () => GroupList.parse((await server.app.inject({ method: 'GET', url: '/v1/groups', headers: bearer(ana.token) })).json());

    const first = signedRoster(ana, [bogdan.id]);
    const id = first.roster.groupId;
    assert.equal((await create(first)).statusCode, 201);
    assert.equal((await close(server.app, bogdan)).statusCode, 200);

    // A new group with Bogdan in it, and a next version of the stored roster that still names him.
    assert.deepEqual(await refusal(create(signedRoster(ana, [bogdan.id, carla.id]))), [422, 'closed_member']);
    assert.deepEqual(await refusal(replace(id, signedRoster(ana, [bogdan.id, carla.id], 2, first.roster.salt))), [422, 'closed_member']);
    assert.deepEqual((await list()).groups, [first]);

    // The leader takes the closed account out with the next version.
    const second = signedRoster(ana, [carla.id], 2, first.roster.salt);
    assert.equal((await replace(id, second)).statusCode, 200);
    assert.deepEqual((await list()).groups, [second]);
  } finally {
    await server.close();
  }
});

test('the state of an account is open, closed, or not found, and asking needs no session', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const state = (id: string) => server.app.inject({ method: 'GET', url: `/v1/accounts/${id}/state` });

    const open = await state(ana.id);
    assert.equal(open.statusCode, 200);
    assert.deepEqual(open.json(), { state: 'open' });

    assert.equal((await close(server.app, ana)).statusCode, 200);
    const closed = await state(ana.id);
    assert.equal(closed.statusCode, 200);
    // With the state comes the statement, so that the device that holds the keys can check it before it deletes them.
    assert.equal(closed.json().state, 'closed');
    const { at, sig } = closed.json().closed;
    assert.ok(isClosingValid({ account: ana.id, closedAt: at, sig }, toB64u(ana.signing.publicKey)));
    assert.equal(isClosingValid({ account: ana.id, closedAt: at + 1, sig }, toB64u(ana.signing.publicKey)), false);

    // An id that the server holds no account for, as after its database was emptied, and a text that is no id.
    assert.deepEqual(await refusal(state(toB64u(randomBytes(16)))), [404, 'not_found']);
    assert.deepEqual(await refusal(state('not-an-account-id')), [422, 'invalid_input']);
  } finally {
    await server.close();
  }
});

test('a closing leaves one entry in the audit log, accepted or refused, and asking for the state leaves none', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const send = sendTo(server);
    const statement = signClosing(ana.id, Date.now(), ana.signing.secretKey);

    assert.equal((await send(statement)).statusCode, 401);
    assert.equal((await send(statement, bogdan)).statusCode, 403);
    assert.equal((await send(signClosing(ana.id, Date.now(), bogdan.signing.secretKey), ana)).statusCode, 422);
    // A body that fails validation, with a text that is no account id where the id belongs.
    assert.equal((await send({ ...statement, account: 'not-an-account-id' }, ana)).statusCode, 422);
    assert.deepEqual(await stateOf(server.app, ana.id), { state: 'open' });
    assert.equal((await send(statement, ana)).statusCode, 200);
    // The same statement again: the session it comes in is over.
    assert.equal((await send(statement, ana)).statusCode, 401);
    assert.deepEqual(await stateOf(server.app, ana.id), { state: 'closed' });

    // What is refused for the closed account is recorded by the route that refuses it: a login, a wrapped key and a roster.
    assert.equal((await login(server.app, ana)).statusCode, 403);
    const task = await newTaskRequest(bogdan, 'A task');
    assert.equal((await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(bogdan.token), payload: task.payload })).statusCode, 201);
    const toAna = await handOverRequest(bogdan, task, { seq: 0, hash: eventHash(task.payload.event) }, ana);
    assert.equal((await server.app.inject({ method: 'POST', url: `/v1/tasks/${task.taskId}/events`, headers: bearer(bogdan.token), payload: toAna })).statusCode, 422);
    const roster = signedRoster(bogdan, [ana.id]);
    assert.equal((await server.app.inject({ method: 'POST', url: '/v1/groups', headers: bearer(bogdan.token), payload: roster })).statusCode, 422);

    // After the entries of the two registrations.
    const entries = auditEntries(server.db).map(({ action, account_id, target, outcome }) => ({ action, account: account_id, target, outcome }));
    assert.deepEqual(entries.slice(2), [
      { action: 'account.close', account: null, target: ana.id, outcome: 'unauthorized' },
      { action: 'account.close', account: bogdan.id, target: ana.id, outcome: 'not_owner' },
      { action: 'account.close', account: ana.id, target: ana.id, outcome: 'invalid_signature' },
      { action: 'account.close', account: ana.id, target: null, outcome: 'invalid_input' },
      { action: 'account.close', account: ana.id, target: ana.id, outcome: 'ok' },
      { action: 'account.close', account: null, target: ana.id, outcome: 'unauthorized' },
      { action: 'auth.login', account: null, target: ana.id, outcome: 'account_closed' },
      { action: 'task.create', account: bogdan.id, target: task.taskId, outcome: 'ok' },
      { action: 'task.append', account: bogdan.id, target: task.taskId, outcome: 'recipient_closed' },
      { action: 'group.create', account: bogdan.id, target: roster.roster.groupId, outcome: 'closed_member' },
    ]);
    assert.equal(verifyChain(server.auditKey, auditEntries(server.db)).intact, true);
  } finally {
    await server.close();
  }
});

test('a database made before accounts could be closed opens with this version, keeps what it held and gets the new table', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'cq-server-'));
  try {
    const master = masterKey(dataDir, 'a passphrase for the tests');
    const hasTable = (db: Db): boolean => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'account_closing'").get() !== undefined;
    const formatOf = (db: Db): string => (db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string }).value;

    // A database with an account and its session, as the version before left it: every table but the new one.
    const before = openDatabase(dataDir, databaseKey(master));
    const old = await buildApp(before, auditKey(master), { log: false });
    let ana: Device;
    let format: string;
    try {
      ana = await register(old, 'ana');
      before.exec('DROP TABLE account_closing');
      assert.equal(hasTable(before), false);
      format = formatOf(before);
    } finally {
      await old.close();
      before.close();
    }

    const after = openDatabase(dataDir, databaseKey(master));
    const app = await buildApp(after, auditKey(master), { log: false });
    try {
      assert.equal(hasTable(after), true);
      // The format of the database is the one it was written in: adding the table is not a new format.
      assert.equal(formatOf(after), format);

      // The account and its session are as they were, and the account can be closed.
      assert.deepEqual(await stateOf(app, ana.id), { state: 'open' });
      assert.equal((await app.inject({ method: 'GET', url: '/v1/me', headers: bearer(ana.token) })).json().id, ana.id);
      assert.equal((await close(app, ana)).statusCode, 200);
      assert.deepEqual(await stateOf(app, ana.id), { state: 'closed' });
    } finally {
      await app.close();
      after.close();
    }
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
