// The shape of everything that travels between a client and the server.
// The server validates requests against these schemas and builds its API documentation
// from them, and the client reads answers with the same ones.

import { z } from 'zod';

import { BOX_PUBLIC_BYTES, WRAP_BYTES } from './wrap.ts';

/** A byte value of a known length, written in base64url without padding. */
function bytes(length: number) {
  return z
    .string()
    .length(Math.ceil((length * 4) / 3))
    .regex(/^[A-Za-z0-9_-]+$/);
}

export const Username = z.string().regex(/^[a-z0-9._-]{3,32}$/);
export const DisplayName = z.string().trim().min(1).max(60);
export const Kind = z.enum(['person', 'agent']);
export const AccountId = bytes(16);
export const Timestamp = z.number().int().nonnegative();

/** The public keys of an account, tied to its names and its kind by its own signature. */
export const KeyBundle = z.strictObject({
  username: Username,
  displayName: DisplayName,
  kind: Kind,
  signPub: bytes(32),
  /** The public key of the hybrid KEM that task keys are wrapped for: ML-KEM-768 followed by X25519. */
  boxPub: bytes(BOX_PUBLIC_BYTES),
  createdAt: Timestamp,
  sig: bytes(64),
});

/**
 * A key bundle with the id of the account, which is the fingerprint of signPub.
 * A closed account also carries the time and the signature of its closing statement. They are not part of
 * the key bundle, which the account signed once, at registration.
 */
export const Account = KeyBundle.extend({
  id: AccountId,
  closed: z.strictObject({ at: Timestamp, sig: bytes(64) }).optional(),
});

/**
 * The statement that closes an account: the signature of its signing key over its id and a time that its device chose.
 * A device sends it before it deletes the private keys, while it can still prove who asks.
 */
export const Closing = z.strictObject({ account: AccountId, closedAt: Timestamp, sig: bytes(64) });

/**
 * What the server says about an account to a device that has no session for it. For a closed account it hands out the
 * closing statement, so that the device can check it with its own key before it acts on the answer.
 */
export const AccountState = z.strictObject({ state: z.enum(['open', 'closed']), closed: z.strictObject({ at: Timestamp, sig: bytes(64) }).optional() });

export const RegisterRequest = z.strictObject({ bundle: KeyBundle, authKey: bytes(32) });
export const ChallengeRequest = z.strictObject({ username: Username });
export const ChallengeResponse = z.strictObject({ challenge: bytes(32), expiresAt: Timestamp });
export const LoginRequest = z.strictObject({
  username: Username,
  authKey: bytes(32),
  challenge: bytes(32),
  sig: bytes(64),
});
export const SessionResponse = z.strictObject({ token: bytes(32), account: Account });
export const AccountList = z.strictObject({ accounts: z.array(Account) });

export const ErrorResponse = z.strictObject({
  error: z.strictObject({ code: z.string(), message: z.string() }),
});

// Tasks

export const TaskId = bytes(16);
export const Hash = bytes(32);

/** The most events a task can hold. The server refuses more. */
export const MOST_EVENTS = 64;
const MOST_RECIPIENTS = 50;

/**
 * An event as it travels and as the server stores it: a header the server can read,
 * a body it cannot, and the signature of the author over all of it.
 */
export const Envelope = z.strictObject({
  taskId: TaskId,
  seq: z.number().int().min(0).max(MOST_EVENTS - 1),
  prev: Hash,
  author: AccountId,
  createdAt: Timestamp,
  recipients: z.array(AccountId).max(MOST_RECIPIENTS),
  nonce: bytes(12),
  ciphertext: z.string().min(22).max(60_000).regex(/^[A-Za-z0-9_-]+$/),
  sig: bytes(64),
});

/** The key of a task, wrapped for one account. */
export const Grant = z.strictObject({ account: AccountId, wrap: bytes(WRAP_BYTES) });

export const AppendRequest = z.strictObject({ event: Envelope, grants: z.array(Grant).max(MOST_RECIPIENTS) });
export const AppendResponse = z.strictObject({ changeId: z.number().int().positive(), hash: Hash });

export const StoredEvent = Envelope.extend({ changeId: z.number().int().positive() });
export const SyncedTask = z.strictObject({
  taskId: TaskId,
  /** Present when the account received the task after the cursor it sent. */
  wrap: bytes(WRAP_BYTES).optional(),
  events: z.array(StoredEvent),
});
export const SyncResponse = z.strictObject({
  cursor: z.number().int().min(0),
  tasks: z.array(SyncedTask),
  /** The accounts that the events above name, so that the client can verify signatures without asking again. */
  accounts: z.array(Account),
});

// Groups

export const GroupId = bytes(16);
export const GroupName = z.string().trim().min(1).max(60);
export const Role = z.enum(['leader', 'member']);

/**
 * Who is in a group, in one version of it. The id of the group is made from the id of the leader
 * and the salt, so only the leader can sign a roster for it.
 */
export const Roster = z.strictObject({
  groupId: GroupId,
  salt: bytes(16),
  version: z.number().int().min(1),
  leader: AccountId,
  name: GroupName,
  /** Pairs of account id and role, sorted by id. A hand-over to the group gives the key of the task to each of them. */
  members: z.array(z.tuple([AccountId, Role])).min(1).max(MOST_RECIPIENTS),
});

export const SignedRoster = z.strictObject({ roster: Roster, sig: bytes(64) });

/** What the server answers after it stored a roster. */
export const GroupResponse = z.strictObject({ groupId: GroupId, version: z.number().int().min(1) });

/**
 * Every group, with the newest roster the server holds for it, and the key bundles of the accounts the
 * rosters name: a client needs the key of each leader to check a roster, and the keys of the members to wrap for them.
 */
export const GroupList = z.strictObject({ groups: z.array(SignedRoster), accounts: z.array(Account) });

// What is inside the encrypted body of an event. Only clients read these.

export const TITLE_LENGTH = 200;
export const DESCRIPTION_LENGTH = 10_000;

export const CreateBody = z.strictObject({
  type: z.literal('create'),
  title: z.string().trim().min(1).max(TITLE_LENGTH),
  description: z.string().max(DESCRIPTION_LENGTH),
  deadline: Timestamp,
});

/**
 * A hand-over names its target. The accounts that receive the key are in the signed envelope.
 * A hand-over to a group carries the roster that its author used, so that every reader, now and later,
 * can check who the members of the group were at that moment.
 */
export const HandoverBody = z.strictObject({
  type: z.literal('handover'),
  target: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('account'), id: AccountId }),
    z.strictObject({ kind: z.literal('group'), id: GroupId, roster: SignedRoster }),
  ]),
});

export const NOTE_LENGTH = 2_000;

/** A completion ends the task. Its author may leave a note for the other participants. */
export const CompleteBody = z.strictObject({
  type: z.literal('complete'),
  note: z.string().max(NOTE_LENGTH).optional(),
});

export const Body = z.discriminatedUnion('type', [CreateBody, HandoverBody, CompleteBody]);

// The real-time channel. It carries a signal and no task data.

/** The first message of a client on the channel: the token of its session. */
export const SocketAuth = z.strictObject({ type: z.literal('auth'), token: bytes(32) });

/** What the server sends: `ready` once the session is accepted, `changed` when the account has something new to synchronize. */
export const SocketMessage = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ready') }),
  z.strictObject({ type: z.literal('changed'), cursor: z.number().int().positive() }),
]);

export type Kind = z.infer<typeof Kind>;
export type KeyBundle = z.infer<typeof KeyBundle>;
export type Account = z.infer<typeof Account>;
export type Closing = z.infer<typeof Closing>;
export type AccountState = z.infer<typeof AccountState>;
export type RegisterRequest = z.infer<typeof RegisterRequest>;
export type ChallengeResponse = z.infer<typeof ChallengeResponse>;
export type LoginRequest = z.infer<typeof LoginRequest>;
export type SessionResponse = z.infer<typeof SessionResponse>;
export type AccountList = z.infer<typeof AccountList>;
export type ErrorResponse = z.infer<typeof ErrorResponse>;
export type Envelope = z.infer<typeof Envelope>;
export type Grant = z.infer<typeof Grant>;
export type AppendRequest = z.infer<typeof AppendRequest>;
export type AppendResponse = z.infer<typeof AppendResponse>;
export type StoredEvent = z.infer<typeof StoredEvent>;
export type SyncedTask = z.infer<typeof SyncedTask>;
export type SyncResponse = z.infer<typeof SyncResponse>;
export type Role = z.infer<typeof Role>;
export type Roster = z.infer<typeof Roster>;
export type SignedRoster = z.infer<typeof SignedRoster>;
export type GroupResponse = z.infer<typeof GroupResponse>;
export type GroupList = z.infer<typeof GroupList>;
export type CreateBody = z.infer<typeof CreateBody>;
export type HandoverBody = z.infer<typeof HandoverBody>;
export type CompleteBody = z.infer<typeof CompleteBody>;
export type Body = z.infer<typeof Body>;
export type SocketAuth = z.infer<typeof SocketAuth>;
export type SocketMessage = z.infer<typeof SocketMessage>;
