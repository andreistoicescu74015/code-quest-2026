// The audit log: one entry for every authentication attempt and every request that changes data, with its outcome.
// The entries form a chain. Each one carries a keyed hash of its own fields and of the hash of the entry before it,
// so an entry that is edited, or removed from anywhere but the end, by someone without the key shows when the chain is verified.
// Entries removed from the end show against the count and the last hash that an earlier verification returned.

import { createHmac } from 'node:crypto';

import { AccountId, GroupId, TaskId } from '@cq/protocol';
import type { ErrorResponse } from '@cq/protocol';
import type { FastifyInstance, FastifyRequest } from 'fastify';

import { accountOfBearer } from './auth.ts';
import { accountByUsername, appendAuditEntry } from './db.ts';
import type { AuditRow, Db } from './db.ts';

/** What the first entry names as the mac of the entry before it. */
const NO_PREVIOUS_ENTRY = Buffer.alloc(32);

/**
 * HMAC-SHA256 over the fields of an entry and the mac of the entry before it. The fields are written as a JSON array
 * in a fixed order. JSON keeps an absent value apart from a text and one field apart from the next, so two entries
 * that differ anywhere give different bytes.
 */
function macOf(key: Buffer, entry: Omit<AuditRow, 'mac'>): Buffer {
  const fields = ['cq1.audit', entry.id, entry.at, entry.account_id, entry.action, entry.target, entry.outcome, entry.ip, entry.prev_mac.toString('base64url')];
  return createHmac('sha256', key).update(JSON.stringify(fields)).digest();
}

/** Adds an entry at the end of the chain. Its id is part of what the mac covers, so it is chosen here and not by the database. */
function record(db: Db, key: Buffer, entry: Pick<AuditRow, 'account_id' | 'action' | 'target' | 'outcome' | 'ip'>): void {
  appendAuditEntry(db, (newest) => {
    const next = { ...entry, id: (newest?.id ?? 0) + 1, at: Date.now(), prev_mac: newest?.mac ?? NO_PREVIOUS_ENTRY };
    return { ...next, mac: macOf(key, next) };
  });
}

export type BrokenEntry = { id: number; reason: 'changed' | 'missing' | 'cut' };

export type ChainCheck =
  | { intact: true; entries: number; lastMac: Buffer }
  | { intact: false; entries: number; lastMac: Buffer; broken: BrokenEntry[] };

/**
 * Walks the whole chain from the first entry and names every entry that does not verify. An edited entry cannot be put
 * right without the key, so the walk goes on past it, and what is done to the log later shows next to it.
 * `changed`: the fields of the entry do not give its mac, so the entry was edited or moved.
 * `missing`: the entry is as it was written, but its prev_mac is not the mac stored in the row in front of it,
 * so an entry before it was removed, or the mac of the row in front of it was replaced.
 * `cut`: the entry at the position that `noted` counts does not carry the noted mac, or the log is shorter than that.
 *
 * Entries removed from the end leave no entry that fails, and the server continues the chain with its next entry.
 * `noted` is what an earlier verification returned, kept outside the server: the number of entries and the last mac.
 * It shows a cut that reaches the entries counted then, and says nothing about entries written after it was taken.
 * Both values are returned for a log that does not verify too: an edited entry stays in the log, and the next
 * verification needs a pair to compare with all the same.
 */
export function verifyChain(key: Buffer, entries: AuditRow[], noted?: { entries: number; lastMac: Buffer }): ChainCheck {
  const broken: BrokenEntry[] = [];
  let previous: Buffer = NO_PREVIOUS_ENTRY;
  for (const entry of entries) {
    if (!macOf(key, entry).equals(entry.mac)) broken.push({ id: entry.id, reason: 'changed' });
    else if (!entry.prev_mac.equals(previous)) broken.push({ id: entry.id, reason: 'missing' });
    // The next link is compared with the mac stored in this row, also when the row failed, so one edit is reported once.
    previous = entry.mac;
  }
  // In a chain that verifies, a row that carries the noted mac is the entry that was noted, and its links hold the entries before it in place.
  if (noted && noted.entries > 0 && !entries[noted.entries - 1]?.mac.equals(noted.lastMac)) broken.push({ id: noted.entries, reason: 'cut' });
  if (broken.length === 0) return { intact: true, entries: entries.length, lastMac: previous };
  return { intact: false, entries: entries.length, lastMac: previous, broken };
}

/** The requests that are recorded, by method and route, with the name of each in the log. A request that only reads is not among them. */
const ACTIONS: Record<string, string | undefined> = {
  'POST /v1/auth/register': 'auth.register',
  'POST /v1/auth/login': 'auth.login',
  'POST /v1/auth/logout': 'auth.logout',
  'POST /v1/accounts/close': 'account.close',
  'POST /v1/tasks': 'task.create',
  'POST /v1/tasks/:id/events': 'task.append',
  'POST /v1/groups': 'group.create',
  'PUT /v1/groups/:id/roster': 'group.update',
};

/**
 * What a request was about: the task of a task route, the group of a group route, the account that a closing statement names,
 * and for a registration or a login the account that the user name belongs to, when there is one. Only ids reach the log.
 * The user name is looked up and not written. The id of a task, of a group or of an account is written only when it has
 * the form of one, because a request that fails validation can carry any text in its place.
 */
function targetOf(db: Db, action: string, request: FastifyRequest): string | null {
  const body = request.body as { username?: unknown; bundle?: { username?: unknown }; account?: unknown; event?: { taskId?: unknown }; roster?: { groupId?: unknown } } | null | undefined;
  const accountNamed = (name: unknown): string | null => (typeof name === 'string' ? (accountByUsername(db, name)?.id ?? null) : null);
  const accountId = (id: unknown): string | null => (AccountId.safeParse(id).success ? (id as string) : null);
  const taskId = (id: unknown): string | null => (TaskId.safeParse(id).success ? (id as string) : null);
  const groupId = (id: unknown): string | null => (GroupId.safeParse(id).success ? (id as string) : null);

  if (action === 'auth.register') return accountNamed(body?.bundle?.username);
  if (action === 'auth.login') return accountNamed(body?.username);
  if (action === 'account.close') return accountId(body?.account);
  if (action === 'task.create') return taskId(body?.event?.taskId);
  if (action === 'task.append') return taskId((request.params as { id?: unknown }).id);
  if (action === 'group.create') return groupId(body?.roster?.groupId);
  if (action === 'group.update') return groupId((request.params as { id?: unknown }).id);
  return null;
}

/** Makes the server write one entry for each recorded request, whether it is accepted or refused. */
export function recordRequests(app: FastifyInstance, db: Db, key: Buffer): void {
  // What has to be read from a recorded request while it arrives: the account of its session, because a logout
  // closes the session, and its address, because a socket no longer knows it once the client has hung up.
  const arrivals = new WeakMap<FastifyRequest, { action: string; accountId: string | null; ip: string }>();
  // A caller over the limit is recorded at its first refusal in a minute. The refusals after it cost the server nothing else, and would grow the log without bound.
  const limitedAt = new Map<string, number>();

  app.addHook('onRequest', async (request) => {
    const action = ACTIONS[`${request.method} ${request.routeOptions.url}`];
    if (action) arrivals.set(request, { action, accountId: accountOfBearer(db, request.headers.authorization, Date.now())?.id ?? null, ip: request.ip });
  });

  // The entry is written when the answer is ready and before it is sent, so a client that hangs up
  // without waiting for the answer is recorded like any other.
  app.addHook('onSend', async (request, reply, payload) => {
    const arrival = arrivals.get(request);
    if (!arrival) return;
    const { action, accountId, ip } = arrival;

    let outcome = 'ok';
    // The code is read from the answer itself, so the log says what the client is told, whichever part of the server refused the request.
    if (reply.statusCode >= 400) outcome = (JSON.parse(payload as string) as ErrorResponse).error.code;
    // A task route answers 201 for an event it stored and 200 for one it already held.
    else if (reply.statusCode === 200 && action.startsWith('task.')) outcome = 'repeated';

    if (outcome === 'rate_limited') {
      const caller = `${ip} ${action}`;
      if (Date.now() - (limitedAt.get(caller) ?? 0) < 60_000) return;
      if (limitedAt.size >= 10_000) limitedAt.clear();
      limitedAt.set(caller, Date.now());
    }
    const target = targetOf(db, action, request);
    // A login comes without a session and opens one: the account that acted is the one that logged in.
    record(db, key, { account_id: action === 'auth.login' ? (outcome === 'ok' ? target : null) : accountId, action, target, outcome, ip });
  });
}
