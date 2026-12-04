// The directory: finding accounts and their public keys, and closing an account.

import { Account, AccountId, AccountList, AccountState, Closing, ErrorResponse, fromB64u, isClosingValid, toB64u } from '@cq/protocol';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { accountOfRequest } from '../auth.ts';
import { accountById, closeAccount, closingOf, searchAccounts } from '../db.ts';
import type { Db } from '../db.ts';
import { ApiError } from '../errors.ts';
import { toAccount } from './auth.ts';

const MOST_ACCOUNTS_IN_AN_ANSWER = 50;

export function accountRoutes(app: FastifyInstance, db: Db): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get(
    '/v1/accounts',
    {
      schema: {
        tags: ['accounts'],
        summary: 'Find accounts by user name or display name',
        querystring: z.strictObject({ search: z.string().max(60).default('') }),
        response: { 200: AccountList, 401: ErrorResponse },
      },
    },
    async (request) => {
      accountOfRequest(db, request.headers.authorization, Date.now());
      return { accounts: searchAccounts(db, request.query.search, MOST_ACCOUNTS_IN_AN_ANSWER).map((row) => toAccount(db, row)) };
    },
  );

  routes.get(
    '/v1/accounts/:id',
    {
      schema: {
        tags: ['accounts'],
        summary: 'One account',
        params: z.strictObject({ id: AccountId }),
        response: { 200: Account, 401: ErrorResponse, 404: ErrorResponse },
      },
    },
    async (request) => {
      accountOfRequest(db, request.headers.authorization, Date.now());
      const account = accountById(db, request.params.id);
      if (!account) throw new ApiError(404, 'not_found', 'There is no account with this id.');
      return toAccount(db, account);
    },
  );

  routes.get(
    '/v1/accounts/:id/state',
    {
      schema: {
        tags: ['accounts'],
        summary: 'Whether the server knows an account, and whether it is closed',
        params: z.strictObject({ id: AccountId }),
        response: { 200: AccountState, 404: ErrorResponse },
      },
    },
    async (request) => {
      // No session is asked for: a device calls this for an account it is not logged in to, before it deletes the keys
      // of that account. The answer holds nothing that the directory does not give to every registered account.
      if (!accountById(db, request.params.id)) throw new ApiError(404, 'not_found', 'There is no account with this id.');
      // The statement goes with the answer: a device deletes its keys on this answer, and it has to be able to check that the account signed the closing.
      const closing = closingOf(db, request.params.id);
      return closing ? { state: 'closed' as const, closed: { at: closing.closed_at, sig: toB64u(closing.sig) } } : { state: 'open' as const };
    },
  );

  routes.post(
    '/v1/accounts/close',
    {
      schema: {
        tags: ['accounts'],
        summary: 'Close the account of the session, with a statement that its device signed',
        body: Closing,
        response: { 200: Account, 401: ErrorResponse, 403: ErrorResponse, 422: ErrorResponse },
      },
    },
    async (request) => {
      const account = accountOfRequest(db, request.headers.authorization, Date.now());
      const closing = request.body;
      if (closing.account !== account.id) throw new ApiError(403, 'not_owner', 'An account is closed from a session of its own.');
      // A session token alone does not close an account: the signature takes the private key, which only the device holds.
      if (!isClosingValid(closing, toB64u(account.sign_pub))) throw new ApiError(422, 'invalid_signature', 'The closing statement is not signed by the account.');
      closeAccount(db, { account_id: account.id, closed_at: closing.closedAt, sig: Buffer.from(fromB64u(closing.sig)) });
      return toAccount(db, account);
    },
  );
}
