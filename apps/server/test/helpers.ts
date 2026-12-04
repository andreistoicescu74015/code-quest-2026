// What the server tests share: a server on a temporary database, and a client that
// does what a real device does, with the protocol package.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  accountIdOf,
  authKeyOf,
  makeBundle,
  newBoxKeyPair,
  newSigningKeyPair,
  NO_PREVIOUS_EVENT,
  randomBytes,
  sealEvent,
  signLogin,
  signRoster,
  toB64u,
  wrapInfo,
  wrapKey,
} from '@cq/protocol';
import type { KeyPair, Role, SignedRoster } from '@cq/protocol';
import type { FastifyInstance } from 'fastify';

import { buildApp } from '../src/app.ts';
import type { AppOptions } from '../src/app.ts';
import { auditKey, databaseKey, masterKey, openDatabase } from '../src/db.ts';
import type { Db } from '../src/db.ts';

export type TestServer = { app: FastifyInstance; db: Db; auditKey: Buffer; dataDir: string; close: () => Promise<void> };

export async function startTestServer(options: Omit<AppOptions, 'log'> = {}): Promise<TestServer> {
  const dataDir = mkdtempSync(join(tmpdir(), 'cq-server-'));
  const master = masterKey(dataDir, 'a passphrase for the tests');
  const db = openDatabase(dataDir, databaseKey(master));
  const app = await buildApp(db, auditKey(master), { ...options, log: false });
  const close = async (): Promise<void> => {
    await app.close();
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  };
  return { app, db, auditKey: auditKey(master), dataDir, close };
}

/** A device with the keys of one account. */
export type Device = { username: string; password: string; id: string; signing: KeyPair; box: KeyPair; token: string };

export function bearer(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

export async function register(app: FastifyInstance, username: string, displayName = username, password = 'a good password'): Promise<Device> {
  const signing = newSigningKeyPair();
  const box = await newBoxKeyPair();
  const bundle = makeBundle({ username, displayName, kind: 'person' }, signing, box, Date.now());
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/register',
    payload: { bundle, authKey: authKeyOf(username, password) },
  });
  if (response.statusCode !== 201) throw new Error(`register ${username}: ${response.statusCode} ${response.body}`);
  return { username, password, id: accountIdOf(signing.publicKey), signing, box, token: response.json().token };
}

/** A task as its creator's device makes it: a new key, the first event, and the key wrapped for the creator. */
export async function newTaskRequest(device: Device, title: string, description = 'A description.') {
  const taskId = toB64u(randomBytes(16));
  const taskKey = randomBytes(32);
  const event = sealEvent(
    { taskId, seq: 0, prev: NO_PREVIOUS_EVENT, author: device.id, createdAt: Date.now(), recipients: [device.id] },
    { type: 'create', title, description, deadline: Date.now() + 86_400_000 },
    taskKey,
    device.signing.secretKey,
  );
  const wrap = toB64u(await wrapKey(device.box.publicKey, taskKey, wrapInfo(taskId, device.id)));
  return { taskId, taskKey, payload: { event, grants: [{ account: device.id, wrap }] } };
}

/** A hand-over as the device of a participant makes it: the event, and the key of the task wrapped for the recipient. */
export async function handOverRequest(
  from: Device,
  task: { taskId: string; taskKey: Uint8Array },
  head: { seq: number; hash: string },
  to: Pick<Device, 'id' | 'box'>,
) {
  const event = sealEvent(
    { taskId: task.taskId, seq: head.seq + 1, prev: head.hash, author: from.id, createdAt: Date.now(), recipients: [to.id] },
    { type: 'handover', target: { kind: 'account', id: to.id } },
    task.taskKey,
    from.signing.secretKey,
  );
  const wrap = toB64u(await wrapKey(to.box.publicKey, task.taskKey, wrapInfo(task.taskId, to.id)));
  return { event, grants: [{ account: to.id, wrap }] };
}

/**
 * A roster as the device of the leader makes it: the leader, the other members by their ids, and the signature of the device.
 * A new group draws its salt. A next version is given the salt of the roster before it.
 */
export function signedRoster(leader: Device, others: string[], version = 1, salt = toB64u(randomBytes(16))): SignedRoster {
  return signRoster(
    { salt, version, leader: leader.id, name: 'QA team', members: [[leader.id, 'leader'], ...others.map((id): [string, Role] => [id, 'member'])] },
    leader.signing.secretKey,
  );
}

/** The two requests of a login. Returns the answer of the second. */
export async function login(app: FastifyInstance, device: Pick<Device, 'username' | 'password' | 'signing'>) {
  const challenge = (await app.inject({ method: 'POST', url: '/v1/auth/challenge', payload: { username: device.username } })).json().challenge as string;
  return app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    payload: {
      username: device.username,
      authKey: authKeyOf(device.username, device.password),
      challenge,
      sig: signLogin(device.username, challenge, device.signing.secretKey),
    },
  });
}
