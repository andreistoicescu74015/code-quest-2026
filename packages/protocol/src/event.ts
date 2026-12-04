// One event of a task: encrypting and signing it, checking its signature, hashing it, opening it.

import { decrypt, encrypt, NONCE_BYTES, randomBytes, sha256, sign, verify } from './crypto.ts';
import { concat, fromB64u, fromUtf8, signingInput, toB64u, utf8 } from './encoding.ts';
import { Body } from './schemas.ts';
import type { Envelope } from './schemas.ts';

/** What the first event of a task names as its predecessor: 32 zero bytes. */
export const NO_PREVIOUS_EVENT = toB64u(new Uint8Array(32));

/** A body is padded to a multiple of this many bytes, so that its size says little about its content. */
const PADDING_STEP = 256;

/** What the author decides about an event, before it is encrypted and signed. */
export type EventHeader = Pick<Envelope, 'taskId' | 'seq' | 'prev' | 'author' | 'createdAt' | 'recipients'>;

function signedBytes(envelope: Omit<Envelope, 'sig'>): Uint8Array {
  return signingInput(
    'cq1.event',
    envelope.taskId,
    envelope.seq,
    envelope.prev,
    envelope.author,
    envelope.createdAt,
    envelope.recipients,
    envelope.nonce,
    envelope.ciphertext,
  );
}

/** Ties a ciphertext to its task, its position and its author: moved anywhere else, it does not decrypt. */
function associatedData(header: Pick<Envelope, 'taskId' | 'seq' | 'prev' | 'author'>): Uint8Array {
  return signingInput('cq1.event.aad', header.taskId, header.seq, header.prev, header.author);
}

function pad(bytes: Uint8Array): Uint8Array {
  // Spaces after a JSON text do not change what it parses to.
  const padded = new Uint8Array(Math.ceil(bytes.length / PADDING_STEP) * PADDING_STEP).fill(0x20);
  padded.set(bytes);
  return padded;
}

/** Encrypts the body with the key of the task and signs the whole envelope with the key of the author. */
export function sealEvent(header: EventHeader, body: Body, taskKey: Uint8Array, signSecret: Uint8Array): Envelope {
  const recipients = [...header.recipients].sort();
  // A fresh nonce for every encryption, also when an event is made again for a new position.
  const nonce = randomBytes(NONCE_BYTES);
  const ciphertext = encrypt(taskKey, nonce, pad(utf8(JSON.stringify(body))), associatedData(header));
  const unsigned = {
    taskId: header.taskId,
    seq: header.seq,
    prev: header.prev,
    author: header.author,
    createdAt: header.createdAt,
    recipients,
    nonce: toB64u(nonce),
    ciphertext: toB64u(ciphertext),
  };
  return { ...unsigned, sig: toB64u(sign(signedBytes(unsigned), signSecret)) };
}

/** Whether the envelope is signed by this key, and lists its recipients in the one accepted order. */
export function isEnvelopeSigned(envelope: Envelope, signPub: string): boolean {
  const { sig, ...unsigned } = envelope;
  const inOrder = envelope.recipients.every((id, i) => i === 0 || envelope.recipients[i - 1] < id);
  try {
    return inOrder && verify(fromB64u(sig), signedBytes(unsigned), fromB64u(signPub));
  } catch {
    return false;
  }
}

/** The hash that the next event of the task has to name as its predecessor. */
export function eventHash(envelope: Envelope): string {
  const { sig, ...unsigned } = envelope;
  return toB64u(sha256(concat(signedBytes(unsigned), fromB64u(sig))));
}

/** Decrypts the body and checks its shape. Throws when the key is wrong or anything was changed. */
export function openEvent(envelope: Envelope, taskKey: Uint8Array): Body {
  const plaintext = decrypt(taskKey, fromB64u(envelope.nonce), fromB64u(envelope.ciphertext), associatedData(envelope));
  return Body.parse(JSON.parse(fromUtf8(plaintext)));
}

/** What a wrapped task key is tied to: its task and the account it is wrapped for. */
export function wrapInfo(taskId: string, recipientId: string): Uint8Array {
  return signingInput('cq1.wrap', taskId, recipientId);
}
