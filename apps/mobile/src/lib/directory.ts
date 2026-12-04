// The directory: the search of accounts, and what this device remembers about user names.
// A user name belongs to one account for good: an account cannot be renamed, and the name of a closed
// account stays reserved. So the device remembers the id it first saw under each user name, and an
// account that the server later shows under that name with another id is not offered for a task.

import { AccountList, isAccountValid } from '@cq/protocol';
import type { Account } from '@cq/protocol';
import { useEffect, useState } from 'react';

import { errorText } from '@/i18n/strings';
import { ApiFailure, call } from '@/lib/api';
import { addLogEntry } from '@/lib/log';
import type { OpenSession } from '@/lib/session';
import { readStored, writeStored } from '@/lib/store';

/**
 * An account of a search answer whose key bundle verifies. `closed` says that it carries a closing statement,
 * `nameChanged` that this device first saw its user name with another account id.
 */
export type Found = { account: Account; closed: boolean; nameChanged: boolean };

/** Whether an account may be given a task or a place in a group. */
export function canReceive(found: Found): boolean {
  return !found.closed && !found.nameChanged;
}

const NAMES = 'names';

// The learning that runs now for each logged-in account, or the last one that ran. Reading the stored names and
// writing them back is not one step, so a learning starts when the one before it has ended.
const turns = new Map<string, Promise<unknown>>();

/**
 * Remembers, for the logged-in account `myId`, the id of each of these accounts under its user name, unless the
 * name is already remembered. Every account passed in has to be verified already. Returns the id first seen
 * under each user name. A device that cannot read what it stored answers with no names, and so warns about none.
 */
export function learnNames(myId: string, accounts: Account[]): Promise<Map<string, string>> {
  const turn = (turns.get(myId) ?? Promise.resolve())
    .then(async () => {
      // Kept as pairs and not as an object: a user name such as "constructor" would read as a field every object has.
      const names = new Map((await readStored<[string, string][]>(myId, NAMES)) ?? []);
      const before = names.size;
      for (const account of accounts) {
        if (!names.has(account.username)) names.set(account.username, account.id);
      }
      if (names.size > before) await writeStored(myId, NAMES, [...names]);
      return names;
    })
    .catch(() => new Map<string, string>());
  turns.set(myId, turn);
  return turn;
}

/**
 * Searches the directory for `text`, after a pause in typing. `found` is null until the first answer. It holds
 * the accounts of the answer whose key bundles verify, the logged-in account among them. `rejected` counts the
 * accounts that were left out, and `error` is the text for a search that failed.
 */
export function useAccountSearch(session: OpenSession, text: string): { found: Found[] | null; rejected: number; error: string | null } {
  const { token } = session;
  const myId = session.account.id;
  const [result, setResult] = useState<{ found: Found[]; rejected: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    // Waits for a pause in typing before it asks the server.
    const timer = setTimeout(async () => {
      try {
        const answer = await call('GET', `/v1/accounts?search=${encodeURIComponent(text.trim())}`, AccountList, { token });
        // The server is not trusted for the keys it hands out: an account whose key bundle does not verify is left out.
        const valid = answer.accounts.filter(isAccountValid);
        if (!current) return;
        // Each account that was left out is a check that failed, and the log of the device keeps it.
        for (const account of answer.accounts) {
          if (!valid.includes(account)) void addLogEntry(myId, { kind: 'check.account', accountId: account.id });
        }
        const names = await learnNames(myId, valid);
        if (!current) return;
        setResult({
          found: valid.map((account) => {
            const knownId = names.get(account.username) ?? account.id;
            const nameChanged = knownId !== account.id;
            // The first time an account is seen under a user name this device knows for another account, the log keeps it.
            if (nameChanged) void addLogEntry(myId, { kind: 'check.name', accountId: account.id, knownId });
            return { account, closed: account.closed !== undefined, nameChanged };
          }),
          rejected: answer.accounts.length - valid.length,
        });
        setError(null);
      } catch (failure) {
        if (current) setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text, token, myId]);

  return { found: result?.found ?? null, rejected: result?.rejected ?? 0, error };
}
