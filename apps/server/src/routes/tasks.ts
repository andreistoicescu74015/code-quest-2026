// Tasks: storing the events that clients send, and handing out what is new.
// The body of an event is ciphertext here. What the server checks is who sent it,
// that it is signed, that it continues the chain, that the wrapped keys match the signed recipients,
// and that none of them is for a closed account.

import {
  AppendRequest,
  AppendResponse,
  ErrorResponse,
  eventHash,
  fromB64u,
  isEnvelopeSigned,
  MOST_EVENTS,
  SyncResponse,
  TaskId,
  toB64u,
} from '@cq/protocol';
import type { StoredEvent } from '@cq/protocol';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { accountOfRequest } from '../auth.ts';
import { accountsByIds, accountsGiven, appendEvent, changesFor } from '../db.ts';
import type { AccountRow, Db, EventRow } from '../db.ts';
import { ApiError } from '../errors.ts';
import type { Hub } from '../realtime.ts';
import { toAccount } from './auth.ts';

const bytes = (value: string): Buffer => Buffer.from(fromB64u(value));

/**
 * The two routes that take an event accept a larger body than the others. The largest request a client has a
 * reason to send is an event with the longest allowed body, about 60 KB, that gives its task to 50 accounts,
 * each with a wrapped key of about 1.6 KB: about 140 KB in all.
 */
const EVENT_BODY_LIMIT = 192 * 1024;

const REFUSALS = {
  task_exists: [409, 'Another task already has this id.'],
  not_found: [404, 'There is no task with this id.'],
  not_reader: [403, 'This account was not given the task.'],
  stale_head: [409, 'The task has changed. Synchronize and try again.'],
  task_full: [409, 'The task holds as many events as a task can.'],
  grant_mismatch: [422, 'The wrapped keys are not exactly for the recipients that the event names.'],
  recipient_closed: [422, 'A recipient of the event is an account that is closed.'],
} as const;

function toEvent(row: EventRow): StoredEvent {
  return {
    changeId: row.change_id,
    taskId: row.task_id,
    seq: row.seq,
    prev: toB64u(row.prev),
    author: row.author_id,
    createdAt: row.created_at,
    recipients: JSON.parse(row.recipients) as string[],
    nonce: toB64u(row.nonce),
    ciphertext: toB64u(row.ciphertext),
    sig: toB64u(row.sig),
  };
}

export function taskRoutes(app: FastifyInstance, db: Db, hub: Hub): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  function append(account: AccountRow, body: AppendRequest, reply: FastifyReply) {
    const { event, grants } = body;
    if (event.author !== account.id) throw new ApiError(403, 'not_author', 'An event is sent by the account that wrote it.');
    if (!isEnvelopeSigned(event, toB64u(account.sign_pub))) throw new ApiError(422, 'invalid_signature', 'The event is not signed by its author.');

    const hash = eventHash(event);
    const result = appendEvent(
      db,
      {
        task_id: event.taskId,
        seq: event.seq,
        prev: bytes(event.prev),
        hash: bytes(hash),
        author_id: event.author,
        created_at: event.createdAt,
        recipients: event.recipients,
        nonce: bytes(event.nonce),
        ciphertext: bytes(event.ciphertext),
        sig: bytes(event.sig),
      },
      grants.map((grant) => ({ account_id: grant.account, wrap: bytes(grant.wrap) })),
      MOST_EVENTS,
      Date.now(),
    );
    if (result.outcome === 'stored') {
      // The wrapped keys of this event are stored by now, so an account that receives the task through it is told as well.
      hub.signal(accountsGiven(db, event.taskId), result.changeId);
      return reply.code(201).send({ changeId: result.changeId, hash });
    }
    if (result.outcome === 'repeated') return reply.code(200).send({ changeId: result.changeId, hash });
    const [status, message] = REFUSALS[result.outcome];
    throw new ApiError(status, result.outcome, message);
  }

  const appendAnswers = { 200: AppendResponse, 201: AppendResponse, 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse, 409: ErrorResponse, 422: ErrorResponse };

  routes.post(
    '/v1/tasks',
    { bodyLimit: EVENT_BODY_LIMIT, schema: { tags: ['tasks'], summary: 'Create a task from its first event', body: AppendRequest, response: appendAnswers } },
    async (request, reply) => {
      const account = accountOfRequest(db, request.headers.authorization, Date.now());
      if (request.body.event.seq !== 0) throw new ApiError(422, 'invalid_input', 'A task is created by its event 0.');
      return append(account, request.body, reply);
    },
  );

  routes.post(
    '/v1/tasks/:id/events',
    {
      bodyLimit: EVENT_BODY_LIMIT,
      schema: {
        tags: ['tasks'],
        summary: 'Append an event to a task, with the wrapped keys it brings',
        params: z.strictObject({ id: TaskId }),
        body: AppendRequest,
        response: appendAnswers,
      },
    },
    async (request, reply) => {
      const account = accountOfRequest(db, request.headers.authorization, Date.now());
      const { event } = request.body;
      if (event.taskId !== request.params.id || event.seq === 0) throw new ApiError(422, 'invalid_input', 'The event does not belong at this address.');
      return append(account, request.body, reply);
    },
  );

  routes.get(
    '/v1/sync',
    {
      schema: {
        tags: ['tasks'],
        summary: 'Everything new for the account since a cursor',
        querystring: z.strictObject({ cursor: z.coerce.number().int().min(0).default(0) }),
        response: { 200: SyncResponse, 401: ErrorResponse },
      },
    },
    async (request) => {
      const account = accountOfRequest(db, request.headers.authorization, Date.now());
      const changes = changesFor(db, account.id, request.query.cursor);
      const tasks = changes.tasks.map((task) => ({
        taskId: task.taskId,
        ...(task.wrap ? { wrap: toB64u(task.wrap) } : {}),
        events: task.events.map(toEvent),
      }));
      // The client needs the keys of everyone these events name, to verify signatures and to draw the chain.
      const named = new Set(tasks.flatMap((task) => task.events.flatMap((event) => [event.author, ...event.recipients])));
      return { cursor: changes.cursor, tasks, accounts: accountsByIds(db, [...named]).map((row) => toAccount(db, row)) };
    },
  );
}
