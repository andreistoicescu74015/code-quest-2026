// A client that was modified to break the rules of a task, for the demo.
// It talks to the server through the same API as the application, with keys of its own:
//
//   node scripts/rogue-client.ts <username of an observer> [server address]
//
// It creates a task, assigns it to the observer, uses the 3 delegations, and then:
//   1. delegates a fourth time. The server stores the event, because it cannot read it.
//      Every honest client rejects it, and the observer sees it marked as rejected.
//   2. sends a hand-over with a wrapped key for an account that the signed event does not name.
//      The server refuses the request.

import {
  Account,
  AccountList,
  accountIdOf,
  AppendResponse,
  authKeyOf,
  ErrorResponse,
  fromB64u,
  isAccountValid,
  makeBundle,
  newBoxKeyPair,
  newSigningKeyPair,
  NO_PREVIOUS_EVENT,
  randomBytes,
  sealEvent,
  SessionResponse,
  toB64u,
  wrapInfo,
  wrapKey,
} from '@cq/protocol';
import type { Envelope, Grant, KeyPair } from '@cq/protocol';

const [observerName, server = 'http://localhost:3000'] = process.argv.slice(2);
if (!observerName) throw new Error('Usage: node scripts/rogue-client.ts <username of an observer> [server address]');

type Me = { id: string; token: string; signing: KeyPair; box: KeyPair; account: Account };

async function post(path: string, body: unknown, token?: string): Promise<{ status: number; data: unknown }> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${server}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}

async function register(username: string, displayName: string): Promise<Me> {
  const signing = newSigningKeyPair();
  const box = await newBoxKeyPair();
  const bundle = makeBundle({ username, displayName, kind: 'person' }, signing, box, Date.now());
  const { status, data } = await post('/v1/auth/register', { bundle, authKey: authKeyOf(username, toB64u(randomBytes(16))) });
  if (status !== 201) throw new Error(`Could not register ${username}: ${JSON.stringify(data)}`);
  const session = SessionResponse.parse(data);
  return { id: accountIdOf(signing.publicKey), token: session.token, signing, box, account: session.account };
}

const run = String(Date.now() % 1_000_000);
const mallory = await register(`mallory${run}`, 'Mallory (client modificat)');
const helpers = await Promise.all([1, 2, 3, 4, 5].map((n) => register(`cont${n}-${run}`, `Cont ${n}`)));

const found = await fetch(`${server}/v1/accounts?search=${encodeURIComponent(observerName)}`, { headers: { authorization: `Bearer ${mallory.token}` } });
const observer = AccountList.parse(await found.json()).accounts.find((account) => account.username === observerName);
if (!observer || !isAccountValid(observer)) throw new Error(`There is no valid account named "${observerName}".`);

// The task, and the key of the task wrapped for whoever receives it.
const taskId = toB64u(randomBytes(16));
const taskKey = randomBytes(32);
const grantFor = async (account: { id: string; boxPub: string }): Promise<Grant> => ({
  account: account.id,
  wrap: toB64u(await wrapKey(fromB64u(account.boxPub), taskKey, wrapInfo(taskId, account.id))),
});
let head = { seq: -1, hash: NO_PREVIOUS_EVENT };

async function send(event: Envelope, grants: Grant[]): Promise<{ status: number; data: unknown }> {
  const answer = await post(event.seq === 0 ? '/v1/tasks' : `/v1/tasks/${taskId}/events`, { event, grants }, mallory.token);
  if (answer.status === 201) head = { seq: event.seq, hash: AppendResponse.parse(answer.data).hash };
  return answer;
}

function handOverTo(target: { id: string }, recipients: string[] = [target.id]): Envelope {
  return sealEvent(
    { taskId, seq: head.seq + 1, prev: head.hash, author: mallory.id, createdAt: Date.now(), recipients },
    { type: 'handover', target: { kind: 'account', id: target.id } },
    taskKey,
    mallory.signing.secretKey,
  );
}

const first = sealEvent(
  { taskId, seq: 0, prev: NO_PREVIOUS_EVENT, author: mallory.id, createdAt: Date.now(), recipients: [mallory.id] },
  { type: 'create', title: 'Task cu reguli încălcate', description: 'Creat de un client modificat, ca să se vadă ce resping clienții cinstiți.', deadline: Date.now() + 86_400_000 },
  taskKey,
  mallory.signing.secretKey,
);
await send(first, [await grantFor(mallory.account)]);
await send(handOverTo(observer), [await grantFor(observer)]);
console.log(`Created a task and assigned it to ${observer.username}.`);
for (const helper of helpers.slice(0, 3)) await send(handOverTo(helper.account), [await grantFor(helper.account)]);
console.log('Used the 3 delegations.');

console.log('\nAttack 1: a fourth delegation.');
const fourth = await send(handOverTo(helpers[3].account), [await grantFor(helpers[3].account)]);
console.log(`  The server answered ${fourth.status}: it stores the event, because it cannot read what the event is.`);
console.log(`  ${observer.username} now sees this hand-over in the task, marked as rejected: the limit of 3 delegations is reached.`);

console.log('\nAttack 2: a key slipped in for an account that the signed event does not name.');
const spy = helpers[4].account;
const slipped = await send(handOverTo(helpers[3].account, []), [await grantFor(spy)]);
const refusal = ErrorResponse.safeParse(slipped.data);
console.log(`  The server answered ${slipped.status}${refusal.success ? ` ${refusal.data.error.code}` : ''}: the wrapped keys have to match the recipients that the author signed.`);

process.exitCode = fourth.status === 201 && slipped.status === 422 ? 0 : 1;
