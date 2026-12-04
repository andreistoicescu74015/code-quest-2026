// The state of a task. Nobody stores it: every client computes it from the events, in order.
//
// Each event passes two kinds of checks. An integrity check that fails means the history was
// damaged or forged from that point, and nothing after it is read. A rule that fails means an
// intact event asked for something the rules of a task forbid: it is left out and reading goes on.

import { eventHash, isEnvelopeSigned, NO_PREVIOUS_EVENT, openEvent } from './event.ts';
import { membersOf, whyRosterInvalid } from './roster.ts';
import type { Body, CompleteBody, Envelope, HandoverBody, Roster } from './schemas.ts';

/** A task can be delegated this many times in total, across all the branches of its chain. */
export const MOST_DELEGATIONS = 3;

/** Why the history of a task stopped being trusted. */
export type Damage = 'wrong_task' | 'wrong_position' | 'broken_chain' | 'unknown_author' | 'bad_signature' | 'unreadable' | 'unknown_leader' | 'conflict';

/** Why an intact event was left out of the state. */
export type Rejection =
  | 'not_the_first_event'
  | 'wrong_recipients'
  | 'not_a_participant'
  | 'no_recipients'
  | 'already_participant'
  | 'limit_reached'
  | 'already_completed'
  | 'bad_roster';

export type HistoryItem = {
  seq: number;
  author: string;
  createdAt: number;
  recipients: string[];
  body: Body;
  /** Set when the event broke a rule and was left out of the state. */
  rejected: Rejection | null;
};

/** One hand-over of the task: an edge of its chain. */
export type Handover = {
  seq: number;
  from: string;
  target: HandoverBody['target'];
  /** The accounts that received the key of the task with this hand-over. */
  recipients: string[];
  at: number;
  /** The first valid hand-over is the assignment, made by the creator. Every other one is a delegation. */
  kind: 'assignment' | 'delegation';
  /** A rejected hand-over is kept, because its recipients received the key all the same. */
  rejected: Rejection | null;
};

export type TaskView = {
  taskId: string;
  title: string;
  description: string;
  deadline: number;
  creator: string;
  createdAt: number;
  status: 'created' | 'assigned' | 'completed';
  /** The event that ended the task: who wrote it, when, and the note they left. */
  completion: { seq: number; by: string; at: number; note: string } | null;
  /** The creator and every account that received the task through a valid hand-over. */
  participants: string[];
  /** The participants who have the task now: they received it and did not hand it over. */
  holders: string[];
  handovers: Handover[];
  /** How many of the delegations are used. The assignment is not one of them. */
  delegationsUsed: number;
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

/** The rule that would stop an account from completing the task, or null. A completed task takes no further change. */
export function whyNotComplete(view: TaskView, author: string): Rejection | null {
  if (!view.participants.includes(author)) return 'not_a_participant';
  if (view.completion) return 'already_completed';
  return null;
}

/** Whether the creator has assigned the task. Every hand-over after the assignment is a delegation. */
function isAssigned(view: TaskView): boolean {
  return view.handovers.some((handover) => !handover.rejected);
}

/**
 * The rule that would stop an account from handing the task over to these recipients, or null.
 * The interface asks before it offers the action, and readTask asks for every hand-over it reads.
 */
export function whyNotHandOver(view: TaskView, author: string, recipients: string[]): Rejection | null {
  const closed = whyNotComplete(view, author);
  if (closed) return closed;
  if (recipients.length === 0) return 'no_recipients';
  if (recipients.some((recipient) => view.participants.includes(recipient))) return 'already_participant';
  if (isAssigned(view) && view.delegationsUsed >= MOST_DELEGATIONS) return 'limit_reached';
  return null;
}

function applyCreate(view: TaskView, envelope: Envelope, body: Extract<Body, { type: 'create' }>): Rejection | null {
  if (envelope.seq !== 0) return 'not_the_first_event';
  if (envelope.recipients.length !== 1 || envelope.recipients[0] !== envelope.author) return 'wrong_recipients';
  view.title = body.title;
  view.description = body.description;
  view.deadline = body.deadline;
  view.creator = envelope.author;
  view.createdAt = envelope.createdAt;
  view.participants = [envelope.author];
  return null;
}

/**
 * The accounts that a hand-over to a group gives the task to: the members who do not take part yet,
 * in the order of the roster, which is the order an envelope lists its recipients in.
 */
export function recipientsInGroup(view: TaskView, roster: Roster): string[] {
  return membersOf(roster).filter((member) => !view.participants.includes(member));
}

/** What is wrong with the target of a hand-over, given the accounts its envelope gives the key to. */
function whyNotThisTarget(view: TaskView, envelope: Envelope, target: HandoverBody['target'], signPubOf: (accountId: string) => string | undefined): Rejection | null {
  // A hand-over to an account gives the key to that account and to nobody else.
  if (target.kind === 'account') return envelope.recipients.length === 1 && envelope.recipients[0] === target.id ? null : 'wrong_recipients';

  // A hand-over to a group shows the roster it used. Only the leader that the id of the group names can have signed it.
  const { roster } = target.roster;
  const leaderKey = signPubOf(roster.leader);
  if (roster.groupId !== target.id || !leaderKey || whyRosterInvalid(target.roster, leaderKey)) return 'bad_roster';
  // The key goes to every member who does not take part yet, and to nobody else.
  const expected = recipientsInGroup(view, roster);
  return expected.length === envelope.recipients.length && expected.every((member, i) => member === envelope.recipients[i]) ? null : 'wrong_recipients';
}

function applyHandover(view: TaskView, envelope: Envelope, body: HandoverBody, signPubOf: (accountId: string) => string | undefined): Rejection | null {
  const rejected = whyNotHandOver(view, envelope.author, envelope.recipients) ?? whyNotThisTarget(view, envelope, body.target, signPubOf);

  const kind = isAssigned(view) ? 'delegation' : 'assignment';
  view.handovers.push({ seq: envelope.seq, from: envelope.author, target: body.target, recipients: envelope.recipients, at: envelope.createdAt, kind, rejected });
  if (rejected) return rejected;

  view.participants.push(...envelope.recipients);
  if (kind === 'delegation') view.delegationsUsed += 1;
  view.status = 'assigned';
  return null;
}

function applyComplete(view: TaskView, envelope: Envelope, body: CompleteBody): Rejection | null {
  const rejected = whyNotComplete(view, envelope.author);
  if (rejected) return rejected;
  // A completion gives the task to nobody.
  if (envelope.recipients.length !== 0) return 'wrong_recipients';
  view.status = 'completed';
  view.completion = { seq: envelope.seq, by: envelope.author, at: envelope.createdAt, note: body.note ?? '' };
  return null;
}

/**
 * Reads the events of a task and computes its state.
 * `signPubOf` gives the signing key of an account whose key bundle the caller has already verified.
 *
 * With `previous`, the state computed from the events read so far, the reading goes on from there,
 * so each event is verified once. What was verified is never replaced: events at positions already
 * read are skipped, whatever a server sends for them, and an event that differs from the verified
 * one at the last position is reported as a conflict, with the state kept as it was.
 */
export function readTask(
  taskId: string,
  envelopes: Envelope[],
  taskKey: Uint8Array,
  signPubOf: (accountId: string) => string | undefined,
  previous?: TaskView,
): TaskView {
  // Nothing is read after the position where a history stopped being trusted.
  if (previous?.damage) return previous;

  let unread = envelopes;
  if (previous?.head) {
    const head = previous.head;
    // A second event for the last verified position means two histories of one task. The device keeps the one it verified.
    const again = envelopes.find((envelope) => envelope.seq === head.seq);
    if (again && eventHash(again) !== head.hash) return { ...previous, damage: { seq: head.seq, reason: 'conflict' } };
    unread = envelopes.filter((envelope) => envelope.seq > head.seq);
  }

  const view: TaskView = previous
    ? { ...previous, participants: [...previous.participants], handovers: [...previous.handovers], history: [...previous.history] }
    : {
        taskId,
        title: '',
        description: '',
        deadline: 0,
        creator: '',
        createdAt: 0,
        status: 'created',
        completion: null,
        participants: [],
        holders: [],
        handovers: [],
        delegationsUsed: 0,
        history: [],
        head: null,
        damage: null,
      };

  const start = view.head ? view.head.seq + 1 : 0;
  let previousHash = view.head ? view.head.hash : NO_PREVIOUS_EVENT;
  for (let position = start; position < start + unread.length; position++) {
    const envelope = unread[position - start];
    let reason = checkIntegrity(envelope, taskId, position, previousHash, signPubOf);
    let body: Body | null = null;
    if (!reason) {
      try {
        body = openEvent(envelope, taskKey);
      } catch {
        reason = 'unreadable';
      }
    }
    // A roster is judged with the signing key of its leader. Without that key the hand-over cannot be judged at all,
    // which is not the same as breaking a rule: reading stops before it, as it does for an author whose key is not known.
    // A rejection would stay in the state for good, while a reading from the first event with the key recovers from this.
    if (body?.type === 'handover' && body.target.kind === 'group' && !signPubOf(body.target.roster.roster.leader)) reason = 'unknown_leader';
    if (reason || !body) {
      view.damage = { seq: position, reason: reason ?? 'unreadable' };
      break;
    }

    previousHash = eventHash(envelope);
    view.head = { seq: position, hash: previousHash };

    // Nothing but a creation can come before the task exists.
    let rejected: Rejection | null;
    if (body.type === 'create') rejected = applyCreate(view, envelope, body);
    else if (view.creator === '') rejected = 'not_a_participant';
    else if (body.type === 'handover') rejected = applyHandover(view, envelope, body, signPubOf);
    else rejected = applyComplete(view, envelope, body);
    view.history.push({ seq: position, author: envelope.author, createdAt: envelope.createdAt, recipients: envelope.recipients, body, rejected });
  }

  // A task whose first event is missing, damaged or not a valid creation has no state to show.
  if (view.creator === '' && !view.damage) view.damage = { seq: 0, reason: 'unreadable' };

  const handedOver = new Set(view.handovers.filter((handover) => !handover.rejected).map((handover) => handover.from));
  view.holders = view.participants.filter((participant) => !handedOver.has(participant));
  return view;
}
