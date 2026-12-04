// A group: its id, and the roster that says who is in it, signed by its leader.
// The server stores and hands out rosters, but it cannot make one: it holds no signing key.

import { accountIdOf } from './account.ts';
import { sha256, sign, verify } from './crypto.ts';
import { fromB64u, signingInput, toB64u } from './encoding.ts';
import type { Roster, SignedRoster } from './schemas.ts';

const ID_BYTES = 16;

/**
 * The id of a group: the first 16 bytes of a hash of the id of its leader and a random salt.
 * An id therefore belongs to one leader, and a roster signed by anyone else does not fit it.
 */
export function groupIdOf(leader: string, salt: string): string {
  return toB64u(sha256(signingInput('cq1.group', leader, salt)).subarray(0, ID_BYTES));
}

function rosterInput(roster: Roster): Uint8Array {
  return signingInput('cq1.roster', roster.groupId, roster.salt, roster.version, roster.leader, roster.name, roster.members);
}

/** What the leader decides about a group. The id follows from the leader and the salt. */
export type RosterFields = Omit<Roster, 'groupId'>;

/** Signs a roster with the key of the leader, with the members in the one accepted order. */
export function signRoster(fields: RosterFields, signSecret: Uint8Array): SignedRoster {
  const roster: Roster = {
    groupId: groupIdOf(fields.leader, fields.salt),
    salt: fields.salt,
    version: fields.version,
    leader: fields.leader,
    name: fields.name.trim(),
    members: [...fields.members].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  };
  return { roster, sig: toB64u(sign(rosterInput(roster), signSecret)) };
}

/** Why a roster cannot be trusted. */
export type RosterFault = 'wrong_group_id' | 'members_not_in_order' | 'wrong_leader' | 'bad_signature';

/**
 * Checks a roster against the signing key of its leader, and says what is wrong with it, or null.
 * The key is taken from a key bundle. It is checked here against the id of the leader, so the
 * chain holds end to end: the group id names the leader, the id of the leader names the key,
 * and the key signed the roster.
 */
export function whyRosterInvalid(signed: SignedRoster, leaderSignPub: string): RosterFault | null {
  const { roster, sig } = signed;
  if (roster.groupId !== groupIdOf(roster.leader, roster.salt)) return 'wrong_group_id';
  // One order and every account once, so that the same members always give the same signed bytes.
  if (!roster.members.every(([id], i) => i === 0 || roster.members[i - 1][0] < id)) return 'members_not_in_order';
  // The leader is a member, and the only one with that role.
  const leaders = roster.members.filter(([, role]) => role === 'leader');
  if (leaders.length !== 1 || leaders[0][0] !== roster.leader) return 'wrong_leader';
  try {
    const key = fromB64u(leaderSignPub);
    if (accountIdOf(key) !== roster.leader || !verify(fromB64u(sig), rosterInput(roster), key)) return 'bad_signature';
  } catch {
    return 'bad_signature';
  }
  return null;
}

/** The ids of the accounts in a roster. */
export function membersOf(roster: Roster): string[] {
  return roster.members.map(([id]) => id);
}
