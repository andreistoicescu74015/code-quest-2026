// Registration, login and logout.

import { randomBytes } from 'node:crypto';

import {
  Account,
  accountIdOf,
  ChallengeRequest,
  ChallengeResponse,
  ErrorResponse,
  fromB64u,
  isBundleValid,
  isLoginSignatureValid,
  LoginRequest,
  RegisterRequest,
  SessionResponse,
  toB64u,
} from '@cq/protocol';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { accountOfRequest, hashAuthKey, newToken, sameHash, SESSION_LIFETIME_MS, tokenHash } from '../auth.ts';
import type { Challenges } from '../auth.ts';
import { accountByUsername, closingOf, deleteSession, insertAccount, insertSession } from '../db.ts';
import type { AccountRow, Db } from '../db.ts';
import { ApiError } from '../errors.ts';

/**
 * An account as the API returns it: its signed key bundle, its id, and, when it is closed, the time and the signature
 * of its closing statement. Every answer that holds an account is made here, so a closed account is marked in all of them.
 */
export function toAccount(db: Db, row: AccountRow): Account {
  const closing = closingOf(db, row.id);
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    kind: row.kind,
    signPub: toB64u(row.sign_pub),
    boxPub: toB64u(row.box_pub),
    createdAt: row.keys_created_at,
    sig: toB64u(row.keys_sig),
    ...(closing ? { closed: { at: closing.closed_at, sig: toB64u(closing.sig) } } : {}),
  };
}

function openSession(db: Db, account: AccountRow): { token: string; account: Account } {
  const token = newToken();
  const now = Date.now();
  insertSession(db, tokenHash(token), account.id, now, now + SESSION_LIFETIME_MS);
  return { token, account: toAccount(db, account) };
}

export function authRoutes(app: FastifyInstance, db: Db, challenges: Challenges): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.post(
    '/v1/auth/register',
    {
      schema: {
        tags: ['auth'],
        summary: 'Create an account from its signed key bundle',
        body: RegisterRequest,
        response: { 201: SessionResponse, 409: ErrorResponse, 422: ErrorResponse },
      },
    },
    async (request, reply) => {
      const { bundle, authKey } = request.body;
      if (!isBundleValid(bundle)) throw new ApiError(422, 'invalid_keys', 'The key bundle is not signed by the signing key it carries.');
      if (accountByUsername(db, bundle.username)) throw new ApiError(409, 'username_taken', 'This user name is taken.');

      const signPub = Buffer.from(fromB64u(bundle.signPub));
      const authSalt = randomBytes(16);
      const account: AccountRow = {
        id: accountIdOf(signPub),
        username: bundle.username,
        display_name: bundle.displayName,
        kind: bundle.kind,
        sign_pub: signPub,
        box_pub: Buffer.from(fromB64u(bundle.boxPub)),
        keys_created_at: bundle.createdAt,
        keys_sig: Buffer.from(fromB64u(bundle.sig)),
        auth_salt: authSalt,
        auth_hash: await hashAuthKey(Buffer.from(fromB64u(authKey)), authSalt),
        created_at: Date.now(),
      };
      if (!insertAccount(db, account)) throw new ApiError(409, 'username_taken', 'This user name or these keys are already registered.');
      return reply.code(201).send(openSession(db, account));
    },
  );

  routes.post(
    '/v1/auth/challenge',
    {
      schema: {
        tags: ['auth'],
        summary: 'Get a random challenge to sign at login',
        body: ChallengeRequest,
        response: { 200: ChallengeResponse },
      },
    },
    async (request) => challenges.issue(request.body.username, Date.now()),
  );

  routes.post(
    '/v1/auth/login',
    {
      schema: {
        tags: ['auth'],
        summary: 'Open a session with the password and a signature of the device',
        body: LoginRequest,
        response: { 200: SessionResponse, 401: ErrorResponse, 403: ErrorResponse },
      },
    },
    async (request) => {
      const { username, authKey, challenge, sig } = request.body;
      // One answer for every reason, so that a refusal does not say which part was wrong.
      const refused = new ApiError(401, 'bad_credentials', 'The user name, the password or the device is not the right one.');

      if (!challenges.take(username, challenge, Date.now())) throw refused;
      const account = accountByUsername(db, username);
      if (!account) throw refused;
      // The signature is checked first: without the private key of the device, no password is even tried.
      if (!isLoginSignatureValid(username, challenge, sig, toB64u(account.sign_pub))) throw refused;
      const hash = await hashAuthKey(Buffer.from(fromB64u(authKey)), account.auth_salt);
      if (!sameHash(hash, account.auth_hash)) throw refused;
      // Said only after both proofs, so that a request without the key and the password of the account learns nothing from the answer.
      if (closingOf(db, account.id)) throw new ApiError(403, 'account_closed', 'This account is closed.');
      return openSession(db, account);
    },
  );

  routes.post(
    '/v1/auth/logout',
    { schema: { tags: ['auth'], summary: 'Close the session', response: { 204: z.null(), 401: ErrorResponse } } },
    async (request, reply) => {
      accountOfRequest(db, request.headers.authorization, Date.now());
      deleteSession(db, tokenHash((request.headers.authorization ?? '').slice('Bearer '.length)));
      return reply.code(204).send(null);
    },
  );

  routes.get(
    '/v1/me',
    { schema: { tags: ['auth'], summary: 'The account of the session', response: { 200: Account, 401: ErrorResponse } } },
    async (request) => toAccount(db, accountOfRequest(db, request.headers.authorization, Date.now())),
  );
}
