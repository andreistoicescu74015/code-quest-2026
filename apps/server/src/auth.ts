// What the server needs to know who is asking: the stored password check, login challenges and session tokens.

import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

import { accountOfSession } from './db.ts';
import type { AccountRow, Db } from './db.ts';
import { ApiError } from './errors.ts';

const CHALLENGE_LIFETIME_MS = 60_000;
export const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;

/**
 * The stored form of the authentication key that a client derives from the password.
 * scrypt with the parameters OWASP gives as the minimum, so a copied database does not
 * let anyone log in or test password guesses quickly.
 */
export function hashAuthKey(authKey: Buffer, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(authKey, salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }, (error, hash) => (error ? reject(error) : resolve(hash)));
  });
}

export function sameHash(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/** A session token is 32 random bytes. The server keeps only its hash. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function tokenHash(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

/** Login challenges, kept in memory: one for each user name, valid for a minute, accepted once. */
export class Challenges {
  private issued = new Map<string, { challenge: string; expiresAt: number }>();

  issue(username: string, now: number): { challenge: string; expiresAt: number } {
    if (this.issued.size > 10_000) {
      for (const [name, entry] of this.issued) if (entry.expiresAt <= now) this.issued.delete(name);
    }
    const entry = { challenge: randomBytes(32).toString('base64url'), expiresAt: now + CHALLENGE_LIFETIME_MS };
    this.issued.set(username, entry);
    return entry;
  }

  /** Whether this is the pending challenge of the user name. Whatever the answer, the challenge is spent. */
  take(username: string, challenge: string, now: number): boolean {
    const entry = this.issued.get(username);
    this.issued.delete(username);
    return entry !== undefined && entry.expiresAt > now && sameHash(Buffer.from(entry.challenge), Buffer.from(challenge));
  }
}

/** The account behind the bearer token of a request, when the token belongs to an open session. */
export function accountOfBearer(db: Db, authorization: string | undefined, now: number): AccountRow | undefined {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization ?? '')?.[1];
  return token ? accountOfSession(db, tokenHash(token), now) : undefined;
}

/** The account behind the bearer token of a request. Refuses with 401 when there is none. */
export function accountOfRequest(db: Db, authorization: string | undefined, now: number): AccountRow {
  const account = accountOfBearer(db, authorization, now);
  if (!account) throw new ApiError(401, 'unauthorized', 'This request needs a valid session.');
  return account;
}
