// Groups: storing the roster that the leader of a group signs, and handing the rosters out.
// The server holds no signing key, so it cannot make a roster or change one. It checks a roster as every
// client does, stores it with its signature as they came, and serves exactly those.

import { ErrorResponse, fromB64u, GroupId, GroupList, GroupResponse, membersOf, SignedRoster, toB64u, whyRosterInvalid } from '@cq/protocol';
import type { Roster } from '@cq/protocol';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { accountOfRequest } from '../auth.ts';
import { accountById, accountsByIds, allGroups, closingOf, groupById, insertGroup, replaceRoster } from '../db.ts';
import type { AccountRow, Db, GroupMember, GroupRow } from '../db.ts';
import { ApiError } from '../errors.ts';
import { toAccount } from './auth.ts';

/** A signed roster as the database holds it: the roster as text, the signature as bytes, and one row for each member. */
function toRows(signed: SignedRoster): { group: GroupRow; members: GroupMember[] } {
  const { roster, sig } = signed;
  return {
    group: { id: roster.groupId, leader_id: roster.leader, version: roster.version, roster: JSON.stringify(roster), roster_sig: Buffer.from(fromB64u(sig)) },
    members: roster.members.map(([account_id, role]) => ({ account_id, role })),
  };
}

function toSignedRoster(row: GroupRow): SignedRoster {
  return { roster: JSON.parse(row.roster) as Roster, sig: toB64u(row.roster_sig) };
}

export function groupRoutes(app: FastifyInstance, db: Db): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  /** Refuses a roster that a client would refuse. It is checked against the signing key that the server stores for the leader. */
  function refuseUnlessSigned(signed: SignedRoster, leader: AccountRow): void {
    const fault = whyRosterInvalid(signed, toB64u(leader.sign_pub));
    if (fault) throw new ApiError(422, 'invalid_signature', `The roster is not one that the leader of its group signed: ${fault}.`);
  }

  function refuseUnknownMembers(roster: Roster): void {
    if (!membersOf(roster).every((id) => accountById(db, id))) throw new ApiError(422, 'unknown_member', 'A member of the roster is not a registered account.');
  }

  /** A hand-over to a group wraps the key of the task for every member, and nobody holds the private key of a closed account. */
  function refuseClosedMembers(roster: Roster): void {
    if (membersOf(roster).some((id) => closingOf(db, id))) throw new ApiError(422, 'closed_member', 'A member of the roster is a closed account.');
  }

  routes.post(
    '/v1/groups',
    {
      schema: {
        tags: ['groups'],
        summary: 'Create a group from a signed roster',
        body: SignedRoster,
        response: { 201: GroupResponse, 401: ErrorResponse, 403: ErrorResponse, 409: ErrorResponse, 422: ErrorResponse },
      },
    },
    async (request, reply) => {
      const account = accountOfRequest(db, request.headers.authorization, Date.now());
      const { roster } = request.body;
      if (roster.leader !== account.id) throw new ApiError(403, 'not_leader', 'A group is created by the account that its roster names as leader.');
      refuseUnlessSigned(request.body, account);
      if (roster.version !== 1) throw new ApiError(422, 'invalid_input', 'A group is created by version 1 of its roster.');
      refuseUnknownMembers(roster);
      refuseClosedMembers(roster);

      const { group, members } = toRows(request.body);
      if (!insertGroup(db, group, members)) throw new ApiError(409, 'group_exists', 'Another group already has this id.');
      return reply.code(201).send({ groupId: roster.groupId, version: roster.version });
    },
  );

  routes.put(
    '/v1/groups/:id/roster',
    {
      schema: {
        tags: ['groups'],
        summary: 'Replace the roster of a group with its next version',
        params: z.strictObject({ id: GroupId }),
        body: SignedRoster,
        response: { 200: GroupResponse, 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse, 409: ErrorResponse, 422: ErrorResponse },
      },
    },
    async (request) => {
      const account = accountOfRequest(db, request.headers.authorization, Date.now());
      const { roster } = request.body;
      if (roster.groupId !== request.params.id) throw new ApiError(422, 'invalid_input', 'The roster does not belong at this address.');
      const stored = groupById(db, roster.groupId);
      if (!stored) throw new ApiError(404, 'not_found', 'There is no group with this id.');
      if (stored.leader_id !== account.id) throw new ApiError(403, 'not_leader', 'The roster of a group is replaced by its leader.');
      // The key is the one of the leader of the stored group. A roster that names another leader does not verify with it.
      refuseUnlessSigned(request.body, account);
      refuseUnknownMembers(roster);
      refuseClosedMembers(roster);

      const { group, members } = toRows(request.body);
      if (!replaceRoster(db, group, members)) throw new ApiError(409, 'stale_version', 'The roster is not the next version of the stored one. Read the groups and try again.');
      return { groupId: roster.groupId, version: roster.version };
    },
  );

  routes.get(
    '/v1/groups',
    { schema: { tags: ['groups'], summary: 'All groups with their rosters', response: { 200: GroupList, 401: ErrorResponse } } },
    async (request) => {
      accountOfRequest(db, request.headers.authorization, Date.now());
      const groups = allGroups(db).map(toSignedRoster);
      // The client needs the key of each leader to check a roster, and the keys of the members to wrap a task key for them.
      // The leader of a group is one of its members.
      const named = new Set(groups.flatMap((group) => membersOf(group.roster)));
      return { groups, accounts: accountsByIds(db, [...named]).map((row) => toAccount(db, row)) };
    },
  );
}
