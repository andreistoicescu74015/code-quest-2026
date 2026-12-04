// The shape of everything that travels between a client and the server.
// The server validates requests against these schemas and builds its API documentation
// from them, and the client reads answers with the same ones.

import { z } from 'zod';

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
  boxPub: bytes(32),
  createdAt: Timestamp,
  sig: bytes(64),
});

/** A key bundle with the id of the account, which is the fingerprint of signPub. */
export const Account = KeyBundle.extend({ id: AccountId });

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

export type Kind = z.infer<typeof Kind>;
export type KeyBundle = z.infer<typeof KeyBundle>;
export type Account = z.infer<typeof Account>;
export type RegisterRequest = z.infer<typeof RegisterRequest>;
export type ChallengeResponse = z.infer<typeof ChallengeResponse>;
export type LoginRequest = z.infer<typeof LoginRequest>;
export type SessionResponse = z.infer<typeof SessionResponse>;
export type AccountList = z.infer<typeof AccountList>;
export type ErrorResponse = z.infer<typeof ErrorResponse>;
