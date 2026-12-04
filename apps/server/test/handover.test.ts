import assert from 'node:assert/strict';
import test from 'node:test';

import { eventHash, fromB64u, readTask, SyncResponse, unwrapKey, wrapInfo } from '@cq/protocol';
import type { FastifyInstance } from 'fastify';

import { bearer, handOverRequest, newTaskRequest, register, startTestServer } from './helpers.ts';
import type { Device } from './helpers.ts';

/** Sends a hand-over and returns the answer with the new head of the task. */
async function send(app: FastifyInstance, from: Device, taskId: string, payload: Awaited<ReturnType<typeof handOverRequest>>) {
  const response = await app.inject({ method: 'POST', url: `/v1/tasks/${taskId}/events`, headers: bearer(from.token), payload });
  return { response, head: { seq: payload.event.seq, hash: eventHash(payload.event) } };
}

/** What a device does after a synchronization: unwrap the key and read the task. */
async function readAs(app: FastifyInstance, device: Device, cursor = 0) {
  const answer = SyncResponse.parse((await app.inject({ method: 'GET', url: `/v1/sync?cursor=${cursor}`, headers: bearer(device.token) })).json());
  const task = answer.tasks[0];
  if (!task?.wrap) return { answer, view: null };
  const taskKey = await unwrapKey(device.box.secretKey, fromB64u(task.wrap), wrapInfo(task.taskId, device.id));
  return { answer, view: readTask(task.taskId, task.events, taskKey, (id) => answer.accounts.find((account) => account.id === id)?.signPub) };
}

test('a hand-over gives the task, with its whole history, to the account it names', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana', 'Ana Pop');
    const bogdan = await register(server.app, 'bogdan', 'Bogdan Ionescu');
    const carla = await register(server.app, 'carla', 'Carla Stan');
    const task = await newTaskRequest(ana, 'Raportul trimestrial');
    const created = await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    const first = { seq: 0, hash: eventHash(task.payload.event) };

    assert.equal((await readAs(server.app, bogdan)).view, null);

    const handed = await send(server.app, ana, task.taskId, await handOverRequest(ana, task, first, bogdan));
    assert.equal(handed.response.statusCode, 201);

    // Bogdan now receives the wrapped key and both events, and reads the same state as Ana.
    const bogdans = await readAs(server.app, bogdan);
    assert.equal(bogdans.view?.title, 'Raportul trimestrial');
    assert.equal(bogdans.view?.status, 'assigned');
    assert.deepEqual(bogdans.view?.participants, [ana.id, bogdan.id]);
    assert.deepEqual(bogdans.view?.holders, [bogdan.id]);
    assert.deepEqual(bogdans.answer.accounts.map((account) => account.username).sort(), ['ana', 'bogdan']);

    // Ana, who already had the task, receives only the new event.
    const anas = SyncResponse.parse((await server.app.inject({ method: 'GET', url: `/v1/sync?cursor=${created.json().changeId}`, headers: bearer(ana.token) })).json());
    assert.equal(anas.tasks[0].wrap, undefined);
    assert.deepEqual(anas.tasks[0].events.map((event) => event.seq), [1]);

    // Carla was given nothing.
    assert.equal((await readAs(server.app, carla)).answer.tasks.length, 0);
    const outsider = await send(server.app, carla, task.taskId, await handOverRequest(carla, task, handed.head, carla));
    assert.equal(outsider.response.statusCode, 403);
    assert.equal(outsider.response.json().error.code, 'not_reader');
  } finally {
    await server.close();
  }
});

test('two events sent for the same position end in one order', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const carla = await register(server.app, 'carla');
    const task = await newTaskRequest(ana, 'Un task');
    await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    const first = { seq: 0, hash: eventHash(task.payload.event) };

    const toBogdan = await handOverRequest(ana, task, first, bogdan);
    const toCarla = await handOverRequest(ana, task, first, carla);
    const [one, two] = await Promise.all([send(server.app, ana, task.taskId, toBogdan), send(server.app, ana, task.taskId, toCarla)]);
    assert.deepEqual([one.response.statusCode, two.response.statusCode].sort(), [201, 409]);
    const refused = one.response.statusCode === 409 ? one : two;
    assert.equal(refused.response.json().error.code, 'stale_head');

    // The one that lost makes its event again for the new position, and it is accepted.
    const winner = one.response.statusCode === 201 ? one : two;
    const again = await send(server.app, ana, task.taskId, await handOverRequest(ana, task, winner.head, refused === one ? bogdan : carla));
    assert.equal(again.response.statusCode, 201);
    assert.equal((await readAs(server.app, ana)).view?.participants.length, 3);
  } finally {
    await server.close();
  }
});

test('the limit of 3 delegations is kept by the clients, because the server cannot read a hand-over', async () => {
  const server = await startTestServer();
  try {
    const names = ['x', 'y', 'z', 't', 'u', 'v'];
    const [x, y, z, t, u, v] = await Promise.all(names.map((name) => register(server.app, `user-${name}`)));
    const task = await newTaskRequest(x, 'Un task');
    await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(x.token), payload: task.payload });
    let head = { seq: 0, hash: eventHash(task.payload.event) };

    // The assignment, 3 delegations, and a fourth one from a client that ignores the rule.
    for (const [from, to] of [[x, y], [y, z], [y, t], [z, u], [u, v]] as const) {
      const sent = await send(server.app, from, task.taskId, await handOverRequest(from, task, head, to));
      assert.equal(sent.response.statusCode, 201);
      head = sent.head;
    }

    const view = (await readAs(server.app, x)).view;
    assert.equal(view?.delegationsUsed, 3);
    assert.equal(view?.history[5].rejected, 'limit_reached');
    assert.equal(view?.participants.includes(v.id), false);
    // The account named by the rejected hand-over did receive the key, and every client shows that.
    assert.deepEqual(view?.handovers[4].recipients, [v.id]);
    assert.equal((await readAs(server.app, v)).view?.participants.includes(v.id), false);
  } finally {
    await server.close();
  }
});

test('a wrapped key is stored once for an account, and an event goes only to its own task', async () => {
  const server = await startTestServer();
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const task = await newTaskRequest(ana, 'Un task');
    const other = await newTaskRequest(ana, 'Alt task');
    await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: task.payload });
    await server.app.inject({ method: 'POST', url: '/v1/tasks', headers: bearer(ana.token), payload: other.payload });
    const first = { seq: 0, hash: eventHash(task.payload.event) };
    const handed = await send(server.app, ana, task.taskId, await handOverRequest(ana, task, first, bogdan));

    // Bogdan hands the task back to Ana, who already holds a key: sending her another one is refused.
    const back = await handOverRequest(bogdan, task, handed.head, ana);
    const withKey = await send(server.app, bogdan, task.taskId, back);
    assert.equal(withKey.response.statusCode, 422);
    assert.equal(withKey.response.json().error.code, 'grant_mismatch');
    // Without a key the server stores the event. The clients reject it, because Ana already participates.
    const withoutKey = await send(server.app, bogdan, task.taskId, { event: back.event, grants: [] });
    assert.equal(withoutKey.response.statusCode, 201);
    assert.equal((await readAs(server.app, ana)).view?.history[2].rejected, 'already_participant');

    // An event of one task sent to the address of another.
    const misplaced = await server.app.inject({ method: 'POST', url: `/v1/tasks/${other.taskId}/events`, headers: bearer(bogdan.token), payload: back });
    assert.equal(misplaced.statusCode, 422);
    assert.equal(misplaced.json().error.code, 'invalid_input');
  } finally {
    await server.close();
  }
});
