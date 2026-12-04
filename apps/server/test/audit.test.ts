import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect } from 'node:net';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { accountIdOf, authKeyOf, eventHash, makeBundle, newBoxKeyPair, newSigningKeyPair, randomBytes, signLogin, toB64u } from '@cq/protocol';

import { verifyChain } from '../src/audit.ts';
import { auditEntries } from '../src/db.ts';
import type { AuditRow } from '../src/db.ts';
import { bearer, handOverRequest, login, newTaskRequest, register, startTestServer } from './helpers.ts';
import type { Device, TestServer } from './helpers.ts';

/** What the log says, in the order it was written, without the times, the addresses and the chain. */
function logged(server: TestServer) {
  return auditEntries(server.db).map(({ action, account_id, target, outcome }) => ({ action, account: account_id, target, outcome }));
}

test('a registration, a login and a logout each leave one entry, accepted or refused', async () => {
  const server = await startTestServer();
  try {
    const started = Date.now();
    const post = (url: string, payload?: object, headers = {}) => server.app.inject({ method: 'POST', url, headers, payload });
    const ioana = await register(server.app, 'ioana');

    // A name that is taken, then a bundle that is not signed, under a name that nobody has.
    const signing = newSigningKeyPair();
    const taken = makeBundle({ username: 'ioana', displayName: 'Another Ioana', kind: 'person' }, signing, await newBoxKeyPair(), Date.now());
    assert.equal((await post('/v1/auth/register', { bundle: taken, authKey: authKeyOf('ioana', 'x') })).statusCode, 409);
    const forged = { ...makeBundle({ username: 'bogdan', displayName: 'Bogdan', kind: 'person' }, signing, await newBoxKeyPair(), Date.now()), kind: 'agent' };
    assert.equal((await post('/v1/auth/register', { bundle: forged, authKey: authKeyOf('bogdan', 'x') })).statusCode, 422);

    // The challenge that comes before each login is not an attempt yet, and leaves nothing.
    assert.equal((await login(server.app, { ...ioana, password: 'a wrong password' })).statusCode, 401);
    assert.equal((await login(server.app, { username: 'nobody', password: 'x', signing: newSigningKeyPair() })).statusCode, 401);
    const session = bearer((await login(server.app, ioana)).json().token);

    assert.equal((await post('/v1/auth/logout', undefined, session)).statusCode, 204);
    assert.equal((await post('/v1/auth/logout', undefined, session)).statusCode, 401);

    assert.deepEqual(logged(server), [
      { action: 'auth.register', account: null, target: ioana.id, outcome: 'ok' },
      { action: 'auth.register', account: null, target: ioana.id, outcome: 'username_taken' },
      { action: 'auth.register', account: null, target: null, outcome: 'invalid_keys' },
      { action: 'auth.login', account: null, target: ioana.id, outcome: 'bad_credentials' },
      { action: 'auth.login', account: null, target: null, outcome: 'bad_credentials' },
      { action: 'auth.login', account: ioana.id, target: ioana.id, outcome: 'ok' },
      { action: 'auth.logout', account: ioana.id, target: null, outcome: 'ok' },
      { action: 'auth.logout', account: null, target: null, outcome: 'unauthorized' },
    ]);
    for (const entry of auditEntries(server.db)) {
      assert.equal(entry.ip, '127.0.0.1');
      assert.ok(entry.at >= started && entry.at <= Date.now());
    }
  } finally {
    await server.close();
  }
});

test('creating a task and appending to it each leave one entry, accepted, repeated or refused', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const task = await newTaskRequest(ana, 'Un task');
    const first = { seq: 0, hash: eventHash(task.payload.event) };
    const create = (payload: object) => server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload });
    const append = (from: Device, payload: object) => server.app.inject({ method: 'POST', url: `/v1/tasks/${task.taskId}/events`, headers: bearer(from.token), payload });

    assert.equal((await create({ event: task.payload.event, grants: [] })).statusCode, 422);
    assert.equal((await create(task.payload)).statusCode, 201);
    assert.equal((await create(task.payload)).statusCode, 200);

    // Bogdan was not given the task. Then Ana hands it to him, sends the same event again,
    // and sends another one for the position that is now taken.
    assert.equal((await append(bogdan, await handOverRequest(bogdan, task, first, bogdan))).statusCode, 403);
    const toBogdan = await handOverRequest(ana, task, first, bogdan);
    assert.equal((await append(ana, toBogdan)).statusCode, 201);
    assert.equal((await append(ana, toBogdan)).statusCode, 200);
    assert.equal((await append(ana, await handOverRequest(ana, task, first, bogdan))).statusCode, 409);

    // After the entries of the two registrations.
    assert.deepEqual(logged(server).slice(2), [
      { action: 'task.create', account: ana.id, target: task.taskId, outcome: 'grant_mismatch' },
      { action: 'task.create', account: ana.id, target: task.taskId, outcome: 'ok' },
      { action: 'task.create', account: ana.id, target: task.taskId, outcome: 'repeated' },
      { action: 'task.append', account: bogdan.id, target: task.taskId, outcome: 'not_reader' },
      { action: 'task.append', account: ana.id, target: task.taskId, outcome: 'ok' },
      { action: 'task.append', account: ana.id, target: task.taskId, outcome: 'repeated' },
      { action: 'task.append', account: ana.id, target: task.taskId, outcome: 'stale_head' },
    ]);
  } finally {
    await server.close();
  }
});

test('a request refused for its form or for its missing session is recorded too', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const task = await newTaskRequest(ana, 'Un task');
    const post = (url: string, payload?: object | string, headers = {}) => server.app.inject({ method: 'POST', url, headers, payload });

    // Bodies that fail validation: a login without its signature, an empty registration, an event whose position is a text.
    assert.equal((await post('/v1/auth/login', { username: 'ana' })).statusCode, 422);
    assert.equal((await post('/v1/auth/register', {})).statusCode, 422);
    assert.equal((await post('/v1/tasks', { event: { ...task.payload.event, seq: 'first' }, grants: [] }, bearer(ana.token))).statusCode, 422);
    // An address that holds no task id, and a body that is not JSON.
    assert.equal((await post('/v1/tasks/not-a-task-id/events', task.payload, bearer(ana.token))).statusCode, 422);
    assert.equal((await post('/v1/auth/login', 'not JSON', { 'content-type': 'application/json' })).statusCode, 400);

    // No session, a token that opens none, and a logout without a session to close.
    assert.equal((await post('/v1/tasks', task.payload)).statusCode, 401);
    assert.equal((await post(`/v1/tasks/${task.taskId}/events`, task.payload, bearer(toB64u(randomBytes(32))))).statusCode, 401);
    assert.equal((await post('/v1/auth/logout')).statusCode, 401);

    // After the entry of the registration. What stands where a task id belongs is recorded only when it has the form of one.
    assert.deepEqual(logged(server).slice(1), [
      { action: 'auth.login', account: null, target: ana.id, outcome: 'invalid_input' },
      { action: 'auth.register', account: null, target: null, outcome: 'invalid_input' },
      { action: 'task.create', account: ana.id, target: task.taskId, outcome: 'invalid_input' },
      { action: 'task.append', account: ana.id, target: null, outcome: 'invalid_input' },
      { action: 'auth.login', account: null, target: null, outcome: 'invalid_request' },
      { action: 'task.create', account: null, target: task.taskId, outcome: 'unauthorized' },
      { action: 'task.append', account: null, target: task.taskId, outcome: 'unauthorized' },
      { action: 'auth.logout', account: null, target: null, outcome: 'unauthorized' },
    ]);
  } finally {
    await server.close();
  }
});

test('requests that only read, and sockets, leave no entry', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const get = (url: string, headers = {}) => server.app.inject({ method: 'GET', url, headers });

    for (const url of ['/health', '/docs/json', '/v1/me', '/v1/accounts?search=a', `/v1/accounts/${ana.id}`, '/v1/sync']) {
      assert.equal((await get(url, bearer(ana.token))).statusCode, 200, url);
    }
    // A read that is refused, an address that is no route, and a challenge that no login follows.
    assert.equal((await get('/v1/sync')).statusCode, 401);
    assert.equal((await server.app.inject({ method: 'POST', url: '/v1/nothing' })).statusCode, 404);
    assert.equal((await server.app.inject({ method: 'POST', url: '/v1/auth/challenge', payload: { username: 'ana' } })).statusCode, 200);

    // A socket that is accepted and one that is refused. injectWS never answers on an application that is not ready.
    await server.app.ready();
    const accepted = await server.app.injectWS('/v1/ws');
    const answer = once(accepted, 'message');
    accepted.send(JSON.stringify({ type: 'auth', token: ana.token }));
    assert.deepEqual(JSON.parse(String((await answer)[0])), { type: 'ready' });
    const refused = await server.app.injectWS('/v1/ws');
    const closed = once(refused, 'close');
    refused.send('not a message of the channel');
    assert.equal((await closed)[0], 4401);

    assert.deepEqual(logged(server), [{ action: 'auth.register', account: null, target: ana.id, outcome: 'ok' }]);
  } finally {
    // The server side of each socket is ended first: a socket joined in memory would otherwise keep the test process alive.
    for (const socket of server.app.websocketServer.clients) socket.terminate();
    await server.close();
  }
});

test('the chain verifies, and names every entry that was edited, removed or moved', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    await login(server.app, { ...ana, password: 'a wrong password' });
    const task = await newTaskRequest(ana, 'Un task');
    await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    await server.app.inject({ method: 'POST', url: '/v1/tasks', payload: task.payload });
    await server.app.inject({ method: 'POST', url: '/v1/auth/logout', headers: bearer(ana.token) });

    const entries = auditEntries(server.db);
    assert.deepEqual(logged(server).map((entry) => entry.outcome), ['ok', 'bad_credentials', 'ok', 'unauthorized', 'ok']);
    assert.deepEqual(entries.map((entry) => entry.id), [1, 2, 3, 4, 5]);
    assert.deepEqual(entries[0].prev_mac, Buffer.alloc(32));
    assert.deepEqual(entries[4].prev_mac, entries[3].mac);
    const noted = { intact: true, entries: 5, lastMac: entries[4].mac };
    assert.deepEqual(verifyChain(server.auditKey, entries), noted);
    /** What a chain of five entries gives when the entries in `broken` do not verify. */
    const brokenAt = (...broken: [number, 'changed' | 'missing'][]) => ({ intact: false, entries: 5, lastMac: entries[4].mac, broken: broken.map(([id, reason]) => ({ id, reason })) });
    // The key is what makes the chain: with another one, no entry verifies.
    assert.deepEqual(verifyChain(Buffer.alloc(32, 1), entries), brokenAt([1, 'changed'], [2, 'changed'], [3, 'changed'], [4, 'changed'], [5, 'changed']));

    /** What the verification says after a change made straight in the database, as by someone who holds it without the audit key. The change is then undone. */
    const verdictAfter = (change: string) => {
      server.db.exec(`BEGIN; ${change}`);
      try {
        return verifyChain(server.auditKey, auditEntries(server.db));
      } finally {
        server.db.exec('ROLLBACK');
      }
    };

    // Every field of an entry is under its mac. Entry 2 is the refused login, turned into a successful one.
    assert.deepEqual(verdictAfter("UPDATE audit_entry SET outcome = 'ok' WHERE id = 2"), brokenAt([2, 'changed']));
    for (const field of ['at = at - 60000', 'account_id = NULL', "action = 'task.append'", 'target = NULL', "ip = '10.0.0.9'", 'prev_mac = zeroblob(32)']) {
      assert.deepEqual(verdictAfter(`UPDATE audit_entry SET ${field} WHERE id = 3`), brokenAt([3, 'changed']), field);
    }
    // An entry whose mac was replaced does not verify, and the entry after it no longer continues it.
    assert.deepEqual(verdictAfter('UPDATE audit_entry SET mac = zeroblob(32) WHERE id = 3'), brokenAt([3, 'changed'], [4, 'missing']));

    // An entry removed from the middle, or from the start, shows at the entry that came after it.
    assert.deepEqual(verdictAfter('DELETE FROM audit_entry WHERE id = 3'), { ...brokenAt([4, 'missing']), entries: 4 });
    assert.deepEqual(verdictAfter('DELETE FROM audit_entry WHERE id = 1'), { ...brokenAt([2, 'missing']), entries: 4 });

    // Entries 2 and 3 trade places. The id of an entry is under its mac, so neither verifies, and entry 4 no longer continues the row in front of it.
    const swapped = verdictAfter('UPDATE audit_entry SET id = 0 WHERE id = 2; UPDATE audit_entry SET id = 2 WHERE id = 3; UPDATE audit_entry SET id = 3 WHERE id = 0');
    assert.deepEqual(swapped, brokenAt([2, 'changed'], [3, 'changed'], [4, 'missing']));

    // Entries removed from the end leave a chain that verifies. Only the count and the last mac differ from the ones noted before.
    assert.deepEqual(verdictAfter('DELETE FROM audit_entry WHERE id > 3'), { intact: true, entries: 3, lastMac: entries[2].mac });
    assert.notDeepEqual(entries[2].mac, noted.lastMac);

    assert.deepEqual(verifyChain(server.auditKey, auditEntries(server.db)), noted);
  } finally {
    await server.close();
  }
});

test('an entry that stays broken hides nothing that is done to the log after it', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    await login(server.app, { ...ana, password: 'a wrong password' });
    const task = await newTaskRequest(ana, 'A task');
    await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    await server.app.inject({ method: 'POST', url: '/v1/tasks', payload: task.payload });
    await login(server.app, { ...ana, password: 'another wrong password' });
    await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    await server.app.inject({ method: 'POST', url: '/v1/auth/logout', headers: bearer(ana.token) });

    const written = auditEntries(server.db);
    assert.deepEqual(written.map((entry) => entry.outcome), ['ok', 'bad_credentials', 'ok', 'unauthorized', 'bad_credentials', 'repeated', 'ok']);
    const check = () => verifyChain(server.auditKey, auditEntries(server.db));
    const change = (sql: string) => void server.db.exec(sql);

    // The decoy: an old entry is edited. Nobody without the key can put it right, so every later verification meets it first.
    change("UPDATE audit_entry SET outcome = 'username_taken' WHERE id = 1");
    assert.deepEqual(check(), { intact: false, entries: 7, lastMac: written[6].mac, broken: [{ id: 1, reason: 'changed' }] });

    // What is done to the log afterwards has to show next to it: two refused requests are removed from the middle,
    change('DELETE FROM audit_entry WHERE id IN (4, 5)');
    const removed = [
      { id: 1, reason: 'changed' },
      { id: 6, reason: 'missing' },
    ];
    assert.deepEqual(check(), { intact: false, entries: 5, lastMac: written[6].mac, broken: removed });

    // then a refused login is turned into a successful one,
    change("UPDATE audit_entry SET outcome = 'ok' WHERE id = 2");
    const edited = [removed[0], { id: 2, reason: 'changed' }, removed[1]];
    const noted = check();
    assert.deepEqual(noted, { intact: false, entries: 5, lastMac: written[6].mac, broken: edited });

    // and the last entry is cut off. No entry fails for that: the count and the last mac noted from the broken log show it.
    change('DELETE FROM audit_entry WHERE id = 7');
    assert.deepEqual(check(), { intact: false, entries: 4, lastMac: written[5].mac, broken: edited });
    assert.deepEqual(verifyChain(server.auditKey, auditEntries(server.db), noted), { intact: false, entries: 4, lastMac: written[5].mac, broken: [...edited, { id: 5, reason: 'cut' }] });
  } finally {
    await server.close();
  }
});

test('a log cut at its end and written further fails the check against the pair noted before the cut', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    for (const password of ['a first guess', 'a second guess', 'a third guess']) await login(server.app, { ...ana, password });
    const refusedRequest = () => server.app.inject({ method: 'POST', url: '/v1/auth/logout' });

    const before = verifyChain(server.auditKey, auditEntries(server.db));
    assert.ok(before.intact);
    const noted = { entries: before.entries, lastMac: before.lastMac };
    assert.equal(noted.entries, 4);
    /** What the pair gives for a log whose chain verifies and whose fourth entry is not the one that was noted. */
    const cut = (entries: AuditRow[]) => ({ intact: false, entries: entries.length, lastMac: entries[entries.length - 1].mac, broken: [{ id: 4, reason: 'cut' }] });

    // A log that only grew still holds the noted entry at its position.
    await refusedRequest();
    assert.equal(verifyChain(server.auditKey, auditEntries(server.db), noted).intact, true);
    // The pair covers the entries counted when it was taken: one written after it and removed again leaves no trace.
    await refusedRequest();
    server.db.exec('DELETE FROM audit_entry WHERE id = 6');
    assert.equal(verifyChain(server.auditKey, auditEntries(server.db), noted).intact, true);

    // The refused logins are removed by someone who holds the database without the audit key.
    server.db.exec('DELETE FROM audit_entry WHERE id > 1');
    const shortened = auditEntries(server.db);
    assert.deepEqual(verifyChain(server.auditKey, shortened, noted), cut(shortened));

    // The server writes on from the entry that is now the newest, until the log is longer than the one noted.
    for (let sent = 0; sent < 5; sent++) await refusedRequest();
    const continued = auditEntries(server.db);
    assert.deepEqual(continued.map((entry) => entry.id), [1, 2, 3, 4, 5, 6]);
    assert.equal(verifyChain(server.auditKey, continued).intact, true);
    assert.deepEqual(verifyChain(server.auditKey, continued, noted), cut(continued));

    // A log that was emptied starts again at entry 1 and verifies as well.
    server.db.exec('DELETE FROM audit_entry');
    for (let sent = 0; sent < 5; sent++) await refusedRequest();
    const restarted = auditEntries(server.db);
    assert.deepEqual(restarted[0].prev_mac, Buffer.alloc(32));
    assert.equal(verifyChain(server.auditKey, restarted).intact, true);
    assert.deepEqual(verifyChain(server.auditKey, restarted, noted), cut(restarted));
  } finally {
    await server.close();
  }
});

test('the log holds nothing secret and nothing a client typed', async () => {
  const server = await startTestServer();
  try {
    // The names are long on purpose: a short one could turn up by chance.
    const username = 'username-marker-67890';
    const ana = await register(server.app, username, 'DISPLAY-MARKER-67890');
    const bundleSig = (await server.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(ana.token) })).json().sig as string;

    const challenge = (await server.app.inject({ method: 'POST', url: '/v1/auth/challenge', payload: { username } })).json().challenge as string;
    const credentials = { username, authKey: authKeyOf(username, ana.password), challenge, sig: signLogin(username, challenge, ana.signing.secretKey) };
    const token = (await server.app.inject({ method: 'POST', url: '/v1/auth/login', payload: credentials })).json().token as string;
    // The same login again is refused, because its challenge is spent.
    await server.app.inject({ method: 'POST', url: '/v1/auth/login', payload: credentials });

    const task = await newTaskRequest(ana, 'TITLE-MARKER-67890', 'DESCRIPTION-MARKER-67890');
    const { event, grants } = task.payload;
    await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(token), payload: task.payload });
    await server.app.inject({ method: 'POST', url: '/v1/auth/logout', headers: bearer(token) });

    assert.deepEqual(logged(server).map((entry) => `${entry.action} ${entry.outcome}`), ['auth.register ok', 'auth.login ok', 'auth.login bad_credentials', 'task.create ok', 'auth.logout ok']);
    const log = JSON.stringify(auditEntries(server.db));
    const carried = [ana.token, token, credentials.authKey, challenge, credentials.sig, bundleSig, event.sig, event.nonce, event.ciphertext, grants[0].wrap, username, 'MARKER'];
    for (const value of carried) assert.equal(log.includes(value), false);
  } finally {
    await server.close();
  }
});

test('a request is recorded all the same when its client hangs up before the answer', async () => {
  const server = await startTestServer();
  try {
    await server.app.listen({ host: '127.0.0.1', port: 0 });
    const { port } = server.app.server.address() as AddressInfo;
    const signing = newSigningKeyPair();
    const body = JSON.stringify({
      bundle: makeBundle({ username: 'ioana', displayName: 'Ioana', kind: 'person' }, signing, await newBoxKeyPair(), Date.now()),
      authKey: authKeyOf('ioana', 'a good password'),
    });

    // The whole request, then the end of the connection. The server finishes the registration and has nobody to answer.
    const socket = connect(port, '127.0.0.1');
    socket.end(`POST /v1/auth/register HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
    await once(socket, 'close');
    for (let waited = 0; logged(server).length === 0 && waited < 10_000; waited += 20) await sleep(20);

    assert.deepEqual(logged(server), [{ action: 'auth.register', account: null, target: accountIdOf(signing.publicKey), outcome: 'ok' }]);
  } finally {
    await server.close();
  }
});
