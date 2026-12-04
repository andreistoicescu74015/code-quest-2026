// The state of a task. Nobody stores it: every client computes it from the events, in order.
//
// Each event passes two kinds of checks. An integrity check that fails means the history was
// damaged or forged from that point, and nothing after it is read. A rule that fails means an
// intact event asked for something the rules of a task forbid: it is left out and reading goes on.

import { eventHash, isEnvelopeSigned, NO_PREVIOUS_EVENT, openEvent } from './event.ts';
import type { Body, Envelope } from './schemas.ts';

/** Why the history of a task stopped being trusted. */
export type Damage = 'wrong_task' | 'wrong_position' | 'broken_chain' | 'unknown_author' | 'bad_signature' | 'unreadable';

/** Why an intact event was left out of the state. */
export type Rejection = 'not_the_first_event' | 'wrong_recipients';

export type HistoryItem = {
  seq: number;
  author: string;
  createdAt: number;
  recipients: string[];
  body: Body;
  /** Set when the event broke a rule and was left out of the state. */
  rejected: Rejection | null;
};

export type TaskView = {
  taskId: string;
  title: string;
  description: string;
  deadline: number;
  creator: string;
  createdAt: number;
  status: 'created';
  participants: string[];
  /** Every event that was read, including the rejected ones. */
  history: HistoryItem[];
  /** The last event that passed the integrity checks. Two participants can compare it. */
  head: { seq: number; hash: string } | null;
  /** Where the history stopped being trusted, and why. Nothing from that position on was read. */
  damage: { seq: number; reason: Damage } | null;
};

function checkIntegrity(
  envelope: Envelope,
  taskId: string,
  position: number,
  previousHash: string,
  signPubOf: (accountId: string) => string | undefined,
): Damage | null {
  if (envelope.taskId !== taskId) return 'wrong_task';
  if (envelope.seq !== position) return 'wrong_position';
  if (envelope.prev !== previousHash) return 'broken_chain';
  const signPub = signPubOf(envelope.author);
  if (!signPub) return 'unknown_author';
  if (!isEnvelopeSigned(envelope, signPub)) return 'bad_signature';
  return null;
}

/**
 * Reads the events of a task and computes its state.
 * `signPubOf` gives the signing key of an account whose key bundle the caller has already verified.
 */
export function readTask(
  taskId: string,
  envelopes: Envelope[],
  taskKey: Uint8Array,
  signPubOf: (accountId: string) => string | undefined,
): TaskView {
  const view: TaskView = {
    taskId,
    title: '',
    description: '',
    deadline: 0,
    creator: '',
    createdAt: 0,
    status: 'created',
    participants: [],
    history: [],
    head: null,
    damage: null,
  };

  let previousHash = NO_PREVIOUS_EVENT;
  for (let position = 0; position < envelopes.length; position++) {
    const envelope = envelopes[position];
    let reason = checkIntegrity(envelope, taskId, position, previousHash, signPubOf);
    let body: Body | null = null;
    if (!reason) {
      try {
        body = openEvent(envelope, taskKey);
      } catch {
        reason = 'unreadable';
      }
    }
    if (reason || !body) {
      view.damage = { seq: position, reason: reason ?? 'unreadable' };
      break;
    }

    previousHash = eventHash(envelope);
    view.head = { seq: position, hash: previousHash };
    const item: HistoryItem = { seq: position, author: envelope.author, createdAt: envelope.createdAt, recipients: envelope.recipients, body, rejected: null };
    view.history.push(item);

    if (body.type === 'create') {
      if (position !== 0) item.rejected = 'not_the_first_event';
      else if (envelope.recipients.length !== 1 || envelope.recipients[0] !== envelope.author) item.rejected = 'wrong_recipients';
      else {
        view.title = body.title;
        view.description = body.description;
        view.deadline = body.deadline;
        view.creator = envelope.author;
        view.createdAt = envelope.createdAt;
        view.participants = [envelope.author];
      }
    }
  }

  // A task whose first event is missing, damaged or not a valid creation has no state to show.
  if (view.creator === '' && !view.damage) view.damage = { seq: 0, reason: 'unreadable' };
  return view;
}
