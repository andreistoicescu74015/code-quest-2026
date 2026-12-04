// The groups, on the device. A group is its roster, which its leader signs. The server stores the rosters and
// hands them out with the key bundles of the accounts they name, and it is trusted for neither: an account is
// used only if its key bundle verifies, and a roster only if its leader signed it and it is not older than a
// roster that this device has already verified for the same group.

import { GroupList, GroupResponse, isAccountValid, randomBytes, signRoster, toB64u, whyRosterInvalid } from '@cq/protocol';
import type { Account, Role, Roster, RosterFault, SignedRoster } from '@cq/protocol';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { errorText, t } from '@/i18n/strings';
import { ApiFailure, call } from '@/lib/api';
import { addLogEntry } from '@/lib/log';
import type { OpenSession } from '@/lib/session';
import { readStored, writeStored } from '@/lib/store';

/**
 * Why a roster that the server sent is not used: a fault of the roster itself, a leader whose key bundle
 * did not come with it or does not verify, or a version below the one this device has verified.
 */
export type GroupFault = RosterFault | 'unknown_leader' | 'older_version';

/** A group as the server sent it, with what the checks found. A group with a fault is shown as refused and is used for nothing. */
export type Group = { signed: SignedRoster; fault: GroupFault | null };

export type Groups = {
  /** In the order of the server, which is the order in which the groups were created. */
  groups: Group[];
  /** The accounts that the rosters name, each one verified against its id. */
  accounts: Record<string, Account>;
  /** The highest version of its roster that this device has verified for each group. */
  known: Map<string, number>;
};

const VERSIONS = 'groups';

// The work on the remembered versions that runs now for each logged-in account, or the last one that ran.
// Reading the stored versions and writing them back is not one step, so each piece of work starts when the
// one before it has ended: two readings of the groups at the same time cannot lose a version between them.
const turns = new Map<string, Promise<unknown>>();

/**
 * Runs `work` on the versions remembered for the logged-in account `myId`, and stores them when `work` says
 * that it raised one. A device that cannot read or write what it remembers fails here, and uses no group.
 */
function withVersions<T>(myId: string, work: (versions: Map<string, number>) => { result: T; raised: boolean }): Promise<T> {
  const turn = (turns.get(myId) ?? Promise.resolve()).then(async () => {
    // Kept as pairs and not as an object, so that no id can read as a field that every object has.
    const versions = new Map((await readStored<[string, number][]>(myId, VERSIONS)) ?? []);
    const { result, raised } = work(versions);
    if (raised) await writeStored(myId, VERSIONS, [...versions]);
    return result;
  });
  turns.set(
    myId,
    turn.catch(() => undefined),
  );
  return turn;
}

/** Remembers a roster that the logged-in account signed itself and the server accepted. */
function rememberOwn(myId: string, roster: Roster): Promise<void> {
  return withVersions(myId, (versions) => {
    const raised = roster.version > (versions.get(roster.groupId) ?? 0);
    if (raised) versions.set(roster.groupId, roster.version);
    return { result: undefined, raised };
  });
}

/**
 * Reads the groups from the server and checks them. A roster is refused when its leader did not sign it, and
 * when its version is below the highest one this device has verified for its group: the server would be
 * bringing back a roster that the leader has replaced. Each refused roster is written to the log of the device.
 */
export async function readGroups(session: OpenSession): Promise<Groups> {
  const myId = session.account.id;
  const answer = await call('GET', '/v1/groups', GroupList, { token: session.token });

  // The server is not trusted for the keys it hands out: an account is used only if its bundle verifies.
  const accounts: Record<string, Account> = {};
  for (const account of answer.accounts) {
    if (isAccountValid(account)) accounts[account.id] = account;
    else void addLogEntry(myId, { kind: 'check.account', accountId: account.id });
  }

  return withVersions(myId, (versions) => {
    let raised = false;
    const groups = answer.groups.map((signed): Group => {
      const { roster } = signed;
      const leader = accounts[roster.leader];
      const fault = leader ? whyRosterInvalid(signed, leader.signPub) : 'unknown_leader';
      // Only a roster that verifies is remembered. A forged one with a high version would otherwise lock the real one out.
      if (!fault && roster.version > (versions.get(roster.groupId) ?? 0)) {
        versions.set(roster.groupId, roster.version);
        raised = true;
      }
      return { signed, fault };
    });
    // Compared once every roster of the answer has been looked at, so that an older roster is refused
    // also when the same answer holds a newer one after it.
    for (const group of groups) {
      const { roster } = group.signed;
      if (!group.fault && roster.version < (versions.get(roster.groupId) ?? 0)) group.fault = 'older_version';
      if (group.fault) void addLogEntry(myId, { kind: 'check.roster', groupId: roster.groupId, reason: group.fault });
    }
    return { result: { groups, accounts, known: new Map(versions) }, raised };
  });
}

/**
 * Creates a group that the logged-in account leads: version 1 of its roster, with a new random salt, signed
 * with the key of the session. `members` are the ids of the other members. Returns the id of the group.
 */
export async function createGroup(session: OpenSession, name: string, members: string[]): Promise<string> {
  const me = session.account.id;
  const signed = signRoster(
    { salt: toB64u(randomBytes(16)), version: 1, leader: me, name, members: [[me, 'leader'], ...members.map((id): [string, Role] => [id, 'member'])] },
    session.keys.signSecret,
  );
  await call('POST', '/v1/groups', GroupResponse, { token: session.token, body: signed });
  await rememberOwn(me, signed.roster);
  return signed.roster.groupId;
}

/**
 * Replaces the roster of a group that the logged-in account leads with its next version: the same salt and
 * name, and `members` as the ids of the other members. The server refuses it with `stale_version` when
 * `current` is no longer the roster it holds.
 */
export async function replaceRoster(session: OpenSession, current: Roster, members: string[]): Promise<void> {
  const signed = signRoster(
    {
      salt: current.salt,
      version: current.version + 1,
      leader: current.leader,
      name: current.name,
      members: [[current.leader, 'leader'], ...members.map((id): [string, Role] => [id, 'member'])],
    },
    session.keys.signSecret,
  );
  await call('PUT', `/v1/groups/${current.groupId}/roster`, GroupResponse, { token: session.token, body: signed });
  await rememberOwn(session.account.id, signed.roster);
}

/**
 * The groups for a screen, read each time the screen comes to the front. `groups` is null until the first
 * answer, `error` is the text for a reading that failed, and `reload` reads the groups again.
 */
export function useGroups(session: OpenSession): { groups: Groups | null; error: string | null; reload: () => Promise<Groups | null> } {
  const [groups, setGroups] = useState<Groups | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<Groups | null> => {
    try {
      const read = await readGroups(session);
      setGroups(read);
      setError(null);
      return read;
    } catch (failure) {
      setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
      return null;
    }
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { groups, error, reload };
}

/** Why a roster is refused, in words, with both versions when it is older than one this device has seen. */
export function refusalText(group: Group, groups: Groups): string {
  const { roster } = group.signed;
  const text = t('groups.refused', { name: roster.name, reason: t(`group.fault.${group.fault ?? 'bad_signature'}`) });
  if (group.fault !== 'older_version') return text;
  return `${text} ${t('groups.refused.versions', { version: roster.version, known: groups.known.get(roster.groupId) ?? 0 })}`;
}
