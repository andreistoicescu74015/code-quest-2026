import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';

import { eventHash, randomBytes, toB64u } from '@cq/protocol';
import type { WebSocket } from '@fastify/websocket';
import type { FastifyInstance } from 'fastify';

import { bearer, handOverRequest, newTaskRequest, register, startTestServer } from './helpers.ts';
import type { TestServer } from './helpers.ts';

const READY = { type: 'ready' };
const changed = (cursor: number) => ({ type: 'changed', cursor });
const auth = (token: string): string => JSON.stringify({ type: 'auth', token });

/** A socket as a test sees it: every message the server sent on it, and the code it was closed with. */
type Client = { socket: WebSocket; messages: unknown[]; closed: Promise<number> };

/** Opens a socket, with the headers of its handshake when some are given, and sends its first message when there is one. */
async function connect(app: FastifyInstance, first?: string, headers = {}): Promise<Client> {
  // injectWS never answers on an application that is not ready.
  await app.ready();
  const socket = await app.injectWS('/v1/ws', { headers });
  const messages: unknown[] = [];
  socket.on('message', (data) => messages.push(JSON.parse(data.toString())));
  const closed = new Promise<number>((resolve) => socket.once('close', resolve));
  if (first !== undefined) socket.send(first);
  return { socket, messages, closed };
}

/**
 * The code the server closed a socket with, or undefined while the socket is open.
 * The server answers a ping only on an open socket, and after everything it sent before the ping.
 */
async function closeCode(client: Client): Promise<number | undefined> {
  client.socket.ping();
  return Promise.race([client.closed, once(client.socket, 'pong').then(() => undefined)]);
}

/** Everything the server has sent on a socket up to now, with nothing still on its way. */
async function received(client: Client): Promise<unknown[]> {
  await closeCode(client);
  return client.messages;
}

/**
 * Ends the server side of every socket, then the server. injectWS joins the two sides with streams
 * in memory, which do not end the way a TCP connection does: a socket that the server closed would
 * otherwise wait for the 30 seconds ws allows a closing handshake, and keep the test process alive.
 */
async function stop(server: TestServer): Promise<void> {
  for (const socket of server.app.websocketServer.clients) socket.terminate();
  await server.close();
}

test('a socket that presents the token of an open session is answered with ready', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const anas = await connect(server.app, auth(ana.token));
    assert.deepEqual(await received(anas), [READY]);
    assert.equal(await closeCode(anas), undefined);
  } finally {
    await stop(server);
  }
});

test('the channel opens without an Origin, from the origin of the server and from a listed web origin, and from no other', async () => {
  const server = await startTestServer({ webOrigins: ['http://localhost:8090'] });
  try {
    const ana = await register(server.app, 'ana');
    // The address that the client connected to, as its Host header gives it.
    const host = 'server.example:3000';

    // A client that is not a browser, React Native on Android, and the browser client.
    for (const headers of [{ host }, { host, origin: `http://${host}` }, { host, origin: 'http://localhost:8090' }]) {
      const client = await connect(server.app, auth(ana.token), headers);
      assert.deepEqual(await received(client), [READY], JSON.stringify(headers));
    }

    // A page of another site, the default web origin, which this server was not given, and the server's own name under the scheme it does not speak.
    for (const origin of ['http://evil.example', 'http://localhost:8081', `https://${host}`]) {
      await assert.rejects(connect(server.app, auth(ana.token), { host, origin }), { message: 'Unexpected server response: 403' }, origin);
    }

    // The answers to CORS requests follow the same list.
    const allowed = async (origin: string) => (await server.app.inject({ method: 'GET', url: '/health', headers: { origin } })).headers['access-control-allow-origin'];
    assert.equal(await allowed('http://localhost:8090'), 'http://localhost:8090');
    assert.equal(await allowed('http://localhost:8081'), undefined);
    assert.equal(await allowed('http://evil.example'), undefined);
  } finally {
    await stop(server);
  }
});

test('a stored event raises a signal for every account that was given the task, and for nobody else', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const carla = await register(server.app, 'carla');
    const anas = await connect(server.app, auth(ana.token));
    const anasOther = await connect(server.app, auth(ana.token));
    const bogdans = await connect(server.app, auth(bogdan.token));
    const carlas = await connect(server.app, auth(carla.token));
    // What a socket sends after its first message is not read: Bogdan stays connected, as himself.
    bogdans.socket.send(auth(ana.token));
    bogdans.socket.send('not a message of the channel');

    const task = await newTaskRequest(ana, 'The quarterly report');
    const created = await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    assert.equal(created.statusCode, 201);
    // The author is told too, on every socket of the account.
    assert.deepEqual(await received(anas), [READY, changed(created.json().changeId)]);
    assert.deepEqual(await received(anasOther), [READY, changed(created.json().changeId)]);
    assert.deepEqual(await received(bogdans), [READY]);

    // Bogdan receives the task through this very event, and is told about it.
    const first = { seq: 0, hash: eventHash(task.payload.event) };
    const handed = await server.app.inject({
      method: 'POST',
      url: `/v1/tasks/${task.taskId}/events`,
      headers: bearer(ana.token),
      payload: await handOverRequest(ana, task, first, bogdan),
    });
    assert.equal(handed.statusCode, 201);
    assert.deepEqual(await received(bogdans), [READY, changed(handed.json().changeId)]);
    assert.deepEqual(await received(anas), [READY, changed(created.json().changeId), changed(handed.json().changeId)]);
    assert.deepEqual(await received(carlas), [READY]);
  } finally {
    await stop(server);
  }
});

test('an event sent twice raises one signal', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const anas = await connect(server.app, auth(ana.token));
    const task = await newTaskRequest(ana, 'Un task');
    const send = () => server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });

    const stored = await send();
    const repeated = await send();
    assert.deepEqual([stored.statusCode, repeated.statusCode], [201, 200]);
    assert.deepEqual(await received(anas), [READY, changed(stored.json().changeId)]);
  } finally {
    await stop(server);
  }
});

test('a first message that is not the token of an open session closes the socket with code 4401', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const refused = [
      await connect(server.app, auth(toB64u(randomBytes(32)))),
      // The token of Ana, in a message that is not an auth message.
      await connect(server.app, JSON.stringify({ type: 'hello', token: ana.token })),
      await connect(server.app, 'not JSON'),
    ];
    for (const client of refused) assert.equal(await closeCode(client), 4401);

    // A signal for Ana reaches the socket that presented her session, and none of the others.
    const anas = await connect(server.app, auth(ana.token));
    const task = await newTaskRequest(ana, 'Un task');
    const created = await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    assert.deepEqual(await received(anas), [READY, changed(created.json().changeId)]);
    for (const client of refused) assert.deepEqual(client.messages, []);
  } finally {
    await stop(server);
  }
});

test('a first message longer than 1 KB is refused before it is read', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    // 1024 bytes are still read, and refused for what they are. One byte more ends the socket with the code for a message that is too big.
    const atTheLimit = await connect(server.app, 'x'.repeat(1024));
    const overTheLimit = await connect(server.app, 'x'.repeat(1025));
    assert.equal(await closeCode(atTheLimit), 4401);
    assert.equal(await closeCode(overTheLimit), 1009);
    // A token padded past the limit does not open a session either.
    const padded = await connect(server.app, JSON.stringify({ type: 'auth', token: ana.token, padding: 'x'.repeat(1024) }));
    assert.equal(await closeCode(padded), 1009);
    assert.deepEqual(padded.messages, []);
  } finally {
    await stop(server);
  }
});

test('a socket that presents nothing for 5 seconds is closed with code 4408', async (t) => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    /** Opens a socket, sends its first message when one is given, and lets this much time pass for it on a mock clock. */
    const openFor = async (ms: number, first?: string): Promise<Client> => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      const client = await connect(server.app, first);
      // The two sides are joined in memory, so one turn of the event loop is enough for the server to read a first message.
      await new Promise(setImmediate);
      t.mock.timers.tick(ms);
      // The client side of ws ends a closed connection with a timer of its own,
      // so the real clock is back before anything is awaited on the socket.
      t.mock.timers.reset();
      return client;
    };

    const early = await openFor(4_999);
    assert.equal(await closeCode(early), undefined);
    const late = await openFor(5_000);
    // Not 4401: the server has learned nothing about a session, and the client may try again.
    assert.equal(await closeCode(late), 4408);
    // A socket that presented its session in time stays open.
    const anas = await openFor(5_000, auth(ana.token));
    assert.equal(await closeCode(anas), undefined);

    // A socket without a session is told nothing, also while it is open.
    const task = await newTaskRequest(ana, 'Un task');
    const created = await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    assert.deepEqual(await received(anas), [READY, changed(created.json().changeId)]);
    assert.deepEqual(await received(early), []);
    assert.deepEqual(late.messages, []);
  } finally {
    await stop(server);
  }
});

test('after a logout the socket of that session is closed with code 4401 at the next ping', async (t) => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    // From here the ping, every 25 seconds, runs on a mock clock.
    t.mock.timers.enable({ apis: ['setInterval'] });
    const anas = await connect(server.app, auth(ana.token));
    const bogdans = await connect(server.app, auth(bogdan.token));
    assert.deepEqual(await received(anas), [READY]);
    assert.deepEqual(await received(bogdans), [READY]);

    const out = await server.app.inject({ method: 'POST', url: '/v1/auth/logout', headers: bearer(ana.token) });
    assert.equal(out.statusCode, 204);
    t.mock.timers.tick(25_000);
    assert.equal(await closeCode(anas), 4401);
    // The session of Bogdan is open, and his socket stays.
    assert.equal(await closeCode(bogdans), undefined);
  } finally {
    await stop(server);
  }
});
