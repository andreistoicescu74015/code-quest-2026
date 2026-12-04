// What the tests of the rules share: a task with a few people around it.

import { accountIdOf, eventHash, newSigningKeyPair, NO_PREVIOUS_EVENT, randomBytes, readTask, sealEvent, toB64u } from '../src/index.ts';
import type { Body, Envelope, KeyPair, TaskView } from '../src/index.ts';

export type Person = { id: string; signing: KeyPair; signPub: string };

function person(): Person {
  const signing = newSigningKeyPair();
  return { id: accountIdOf(signing.publicKey), signing, signPub: toB64u(signing.publicKey) };
}

/** A task created by X, and a way to append events to it one after another. */
export function scenario() {
  const people = { x: person(), y: person(), z: person(), t: person(), u: person(), v: person(), stranger: person() };
  const keys = new Map(Object.values(people).map((one) => [one.id, one.signPub]));
  const taskId = toB64u(randomBytes(16));
  const taskKey = randomBytes(32);
  const events: Envelope[] = [];
  let time = 1_796_390_000_000;

  const append = (author: Person, recipients: string[], body: Body): void => {
    const prev = events.length === 0 ? NO_PREVIOUS_EVENT : eventHash(events[events.length - 1]);
    events.push(sealEvent({ taskId, seq: events.length, prev, author: author.id, createdAt: time++, recipients }, body, taskKey, author.signing.secretKey));
  };
  const handOver = (from: Person, to: Person): void => append(from, [to.id], { type: 'handover', target: { kind: 'account', id: to.id } });
  const complete = (by: Person, note?: string): void => append(by, [], { type: 'complete', ...(note === undefined ? {} : { note }) });
  const read = (): TaskView => readTask(taskId, events, taskKey, (id) => keys.get(id));
  /** Reads only the events after `previous`, as a device does when it synchronizes. */
  const readOn = (previous: TaskView): TaskView => readTask(taskId, events.slice(previous.history.length), taskKey, (id) => keys.get(id), previous);
  /** Reads whatever a server sends for the task, on top of the state a device holds. */
  const readWith = (previous: TaskView, sent: Envelope[]): TaskView => readTask(taskId, sent, taskKey, (id) => keys.get(id), previous);

  append(people.x, [people.x.id], { type: 'create', title: 'The quarterly report', description: '', deadline: 1_796_500_000_000 });
  return { ...people, keys, events, append, handOver, complete, read, readOn, readWith };
}
