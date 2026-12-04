// The directory: finding accounts and their public keys.

import { Account, AccountId, AccountList, ErrorResponse } from '@cq/protocol';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { accountOfRequest } from '../auth.ts';
import { accountById, searchAccounts } from '../db.ts';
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
      return { accounts: searchAccounts(db, request.query.search, MOST_ACCOUNTS_IN_AN_ANSWER).map(toAccount) };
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
      return toAccount(account);
    },
  );
}
