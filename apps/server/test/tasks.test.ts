import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { eventHash, isAccountValid, newSigningKeyPair, NO_PREVIOUS_EVENT, readTask, sealEvent, SyncResponse, unwrapKey, wrapInfo, fromB64u, toB64u, randomBytes } from '@cq/protocol';

import { bearer, newTaskRequest, register, startTestServer } from './helpers.ts';

test('a task is created, and its creator alone gets it back and can read it', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana', 'Ana Pop');
    const bogdan = await register(server.app, 'bogdan', 'Bogdan Ionescu');
    const task = await newTaskRequest(ana, 'The quarterly report');

    const created = await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().hash, eventHash(task.payload.event));

    const mine = SyncResponse.parse((await server.app.inject({ method: 'GET', url: '/v1/sync', headers: bearer(ana.token) })).json());
    assert.equal(mine.tasks.length, 1);
    assert.equal(mine.cursor, created.json().changeId);
    assert.deepEqual(mine.accounts.map((account) => account.id), [ana.id]);
    assert.ok(mine.accounts.every(isAccountValid));

    // What a device does with the answer: unwrap the key, verify and decrypt the history.
    const synced = mine.tasks[0];
    const taskKey = await unwrapKey(ana.box.secretKey, fromB64u(synced.wrap ?? ''), wrapInfo(synced.taskId, ana.id));
    const view = readTask(synced.taskId, synced.events, taskKey, (id) => mine.accounts.find((account) => account.id === id)?.signPub);
    assert.equal(view.damage, null);
    assert.equal(view.title, 'The quarterly report');
    assert.equal(view.creator, ana.id);

    const theirs = SyncResponse.parse((await server.app.inject({ method: 'GET', url: '/v1/sync', headers: bearer(bogdan.token) })).json());
    assert.equal(theirs.tasks.length, 0);

    const later = SyncResponse.parse((await server.app.inject({ method: 'GET', url: `/v1/sync?cursor=${mine.cursor}`, headers: bearer(ana.token) })).json());
    assert.deepEqual(later, { cursor: mine.cursor, tasks: [], accounts: [] });
  } finally {
    await server.close();
  }
});

test('the server holds no readable part of a task', async () => {
  const server = await startTestServer();
  try {
    // The names are long on purpose: a short one could turn up by chance among random bytes.
    const ana = await register(server.app, 'username-marker-67890', 'DISPLAY-MARKER-67890');
    const task = await newTaskRequest(ana, 'TITLE-MARKER-67890', 'DESCRIPTION-MARKER-67890');
    await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });

    // Even with the database open and decrypted, the row of the event is ciphertext.
    const row = server.db.prepare('SELECT * FROM task_event').get() as { ciphertext: Buffer; recipients: string };
    assert.equal(row.ciphertext.includes('MARKER'), false);
    assert.equal(row.ciphertext.length, 256 + 16);
    const everything = JSON.stringify(server.db.prepare('SELECT * FROM task_event').all()) + JSON.stringify(server.db.prepare('SELECT * FROM task').all());
    assert.equal(everything.includes('MARKER'), false);

    // And the file on disk is encrypted as a whole.
    server.db.pragma('wal_checkpoint(TRUNCATE)');
    const file = readFileSync(join(server.dataDir, 'server.db'));
    // Not even the directory data, which the server itself can read, is readable in the file.
    assert.equal(file.includes('MARKER'), false);
    assert.equal(file.includes('username-marker'), false);
  } finally {
    await server.close();
  }
});

test('an event sent twice is stored once, and another first event under the same id is refused', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const task = await newTaskRequest(ana, 'Un task');
    const first = await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    const again = await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    assert.equal(first.statusCode, 201);
    assert.equal(again.statusCode, 200);
    assert.equal(again.json().changeId, first.json().changeId);
    assert.equal((server.db.prepare('SELECT count(*) AS events FROM task_event').get() as { events: number }).events, 1);

    const other = sealEvent(
      { taskId: task.taskId, seq: 0, prev: NO_PREVIOUS_EVENT, author: ana.id, createdAt: Date.now(), recipients: [ana.id] },
      { type: 'create', title: 'Alt task', description: '', deadline: 1 },
      task.taskKey,
      ana.signing.secretKey,
    );
    const clash = await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: { event: other, grants: [] } });
    assert.equal(clash.statusCode, 409);
    assert.equal(clash.json().error.code, 'task_exists');
  } finally {
    await server.close();
  }
});

test('the server refuses an event that is not signed by the account that sends it', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const task = await newTaskRequest(ana, 'Un task');

    const noSession = await server.app.inject({ method: 'POST', url: '/v1/tasks', payload: task.payload });
    assert.equal(noSession.statusCode, 401);

    // Bogdan sends an event that names Ana as its author.
    const asAna = await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(bogdan.token), payload: task.payload });
    assert.equal(asAna.statusCode, 403);
    assert.equal(asAna.json().error.code, 'not_author');

    // Ana's session, but the signature was made with another key.
    const stranger = newSigningKeyPair();
    const forged = sealEvent(
      { taskId: task.taskId, seq: 0, prev: NO_PREVIOUS_EVENT, author: ana.id, createdAt: Date.now(), recipients: [ana.id] },
      { type: 'create', title: 'Fals', description: '', deadline: 1 },
      task.taskKey,
      stranger.secretKey,
    );
    const unsigned = await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: { event: forged, grants: task.payload.grants } });
    assert.equal(unsigned.statusCode, 422);
    assert.equal(unsigned.json().error.code, 'invalid_signature');

    // One changed byte in the ciphertext breaks the signature as well.
    const changed = fromB64u(task.payload.event.ciphertext);
    changed[7] ^= 1;
    const tampered = await server.app.inject({
      method: 'POST',
      url: '/v1/tasks',
      headers: bearer(ana.token),
      payload: { event: { ...task.payload.event, ciphertext: toB64u(changed) }, grants: task.payload.grants },
    });
    assert.equal(tampered.json().error.code, 'invalid_signature');
  } finally {
    await server.close();
  }
});

test('the wrapped keys have to be exactly for the signed recipients', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const task = await newTaskRequest(ana, 'Un task');
    const send = (grants: { account: string; wrap: string }[]) =>
      server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: { event: task.payload.event, grants } });
    const wrap = task.payload.grants[0].wrap;

    const none = await send([]);
    assert.equal(none.statusCode, 422);
    assert.equal(none.json().error.code, 'grant_mismatch');
    // A key slipped in for an account that the signed event does not name.
    assert.equal((await send([{ account: ana.id, wrap }, { account: bogdan.id, wrap }])).json().error.code, 'grant_mismatch');
    assert.equal((await send([{ account: bogdan.id, wrap }])).json().error.code, 'grant_mismatch');
    assert.equal((await send([{ account: ana.id, wrap }, { account: ana.id, wrap }])).json().error.code, 'grant_mismatch');
    assert.equal((await send([{ account: ana.id, wrap }])).statusCode, 201);

    // An event for a recipient that is not an account is refused too.
    const ghost = toB64u(randomBytes(16));
    const other = await newTaskRequest(ana, 'Alt task');
    const toGhost = sealEvent(
      { taskId: other.taskId, seq: 0, prev: NO_PREVIOUS_EVENT, author: ana.id, createdAt: Date.now(), recipients: [ghost] },
      { type: 'create', title: 'x', description: '', deadline: 1 },
      other.taskKey,
      ana.signing.secretKey,
    );
    const refused = await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: { event: toGhost, grants: [{ account: ghost, wrap }] } });
    assert.equal(refused.json().error.code, 'grant_mismatch');
  } finally {
    await server.close();
  }
});

test('the routes that take an event accept a larger body than the others, and no route accepts any size', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const task = await newTaskRequest(ana, 'Un task');
    const post = (url: string, bytes: number) =>
      server.app.inject({ method: 'POST', url, headers: { ...bearer(ana.token), 'content-type': 'application/json' }, payload: JSON.stringify({ ...task.payload, filler: 'x'.repeat(bytes) }) });

    // An event that gives its task to 50 accounts, each with its wrapped key, is about 140 KB long.
    // A body of that size is read, and refused here only for the field that no request has.
    const large = await post('/v1/tasks', 150_000);
    assert.equal(large.statusCode, 422);
    assert.equal(large.json().error.code, 'invalid_input');
    // Above its limit, the same route does not read the body at all.
    assert.equal((await post('/v1/tasks', 200_000)).statusCode, 413);
    assert.equal((await post(`/v1/tasks/${task.taskId}/events`, 200_000)).statusCode, 413);
    // A route that takes no event keeps the small limit.
    assert.equal((await post('/v1/auth/login', 100_000)).statusCode, 413);
  } finally {
    await server.close();
  }
});
