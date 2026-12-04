// Closing an account from its device, and making a device forget its accounts.
// A device deletes the keys of an account only when the account is closed on the server or the server
// does not know it. An open account whose keys are gone could still be handed tasks that nobody can open.

import { Account, AccountState, isAccountValid, isClosingValid, signClosing, signingPublicKey, toB64u } from '@cq/protocol';
import type { TaskView } from '@cq/protocol';
import { useSyncExternalStore } from 'react';

import { ApiFailure, call } from '@/lib/api';
import { deviceAccounts, forgetDeviceAccount, loadKeys } from '@/lib/device';
import type { DeviceAccount } from '@/lib/device';
import type { OpenSession } from '@/lib/session';

/** The logged-in account, with what a closing takes from the application: a synchronization of its tasks and the way to drop its session. */
export type OpenAccount = {
  session: OpenSession;
  refresh: () => Promise<TaskView[]>;
  endSession: () => Promise<void>;
};

export type ClosingResult =
  | { outcome: 'closed' }
  // Nothing was sent: the account hands these tasks over or completes them first.
  | { outcome: 'holds_tasks'; tasks: TaskView[] }
  // The error code of the call that failed. Nothing was deleted.
  | { outcome: 'failed'; code: string };

/**
 * The tasks that keep an account from being closed: the ones it holds that are not completed.
 * A task whose history is damaged does not count, because nothing can be done to it.
 * The device keeps this rule. The server cannot: who holds a task is written in the bodies of its events, which the server cannot read.
 */
export function tasksHeldBy(accountId: string, tasks: TaskView[]): TaskView[] {
  return tasks.filter((task) => task.completion === null && task.damage === null && task.holders.includes(accountId));
}

/**
 * What the server says about an account: open, closed, or `unknown` when it holds no account with this id,
 * as after its database was emptied. The route asks for no session. The call fails when the server gives no such answer.
 * A device deletes keys on this answer, so `closed` is believed only together with the closing statement, checked
 * here with the account's own key, which the device holds. Without such a statement the answer is `unproven`:
 * the word of the server alone must not make a device delete the keys of an open account.
 */
async function stateOf(accountId: string, signSecret: Uint8Array | undefined): Promise<'open' | 'closed' | 'unproven' | 'unknown'> {
  try {
    const { state, closed } = await call('GET', `/v1/accounts/${accountId}/state`, AccountState);
    if (state === 'open') return 'open';
    const signed =
      closed !== undefined &&
      signSecret !== undefined &&
      isClosingValid({ account: accountId, closedAt: closed.at, sig: closed.sig }, toB64u(signingPublicKey(signSecret)));
    return signed ? 'closed' : 'unproven';
  } catch (error) {
    if (error instanceof ApiFailure && error.status === 404 && error.code === 'not_found') return 'unknown';
    throw error;
  }
}

/**
 * Closes the logged-in account: asks the rule about held tasks, sends the closing statement signed with the key
 * of the session and, once the server has it, removes the account from the device and drops the session.
 * The server has deleted the session by then. When a call fails, the keys stay on the device.
 */
export async function closeAccount({ session, refresh, endSession }: OpenAccount): Promise<ClosingResult> {
  const { account, token, keys } = session;
  try {
    // Synchronized right before the rule is asked: the device knows only the hand-overs it has read.
    const held = tasksHeldBy(account.id, await refresh());
    if (held.length > 0) return { outcome: 'holds_tasks', tasks: held };
    try {
      const answer = await call('POST', '/v1/accounts/close', Account, { token, body: signClosing(account.id, Date.now(), keys.signSecret) });
      if (answer.id !== account.id || answer.closed === undefined || !isAccountValid(answer)) {
        throw new ApiFailure(0, 'bad_answer', 'The server answered the closing with an account that is not this one, closed.');
      }
    } catch (error) {
      // An answer that did not arrive does not say that the statement was not stored. The state of the account does.
      if (!(error instanceof ApiFailure) || error.code !== 'network' || (await stateOf(account.id, keys.signSecret)) !== 'closed') throw error;
    }
  } catch (error) {
    return { outcome: 'failed', code: error instanceof ApiFailure ? error.code : 'unknown' };
  }
  await forgetDeviceAccount(account.id);
  await endSession();
  return { outcome: 'closed' };
}

/** What happened to one account when the device was asked to forget its accounts. `code` is the error code of the call that failed. */
export type Forgotten = {
  account: DeviceAccount;
  what: 'unknown' | 'closed' | 'unproven' | 'closedNow' | 'open' | 'holds' | 'failed';
  code?: string;
};

type ForgetState = { running: boolean; report: Forgotten[] | null };

// Kept here and not in the screen that starts the run: when the run closes the logged-in account, the session
// ends and every screen is created again, and the new screen has to show what the run did.
let forgetState: ForgetState = { running: false, report: null };
const watchers = new Set<() => void>();

function setForgetState(next: ForgetState): void {
  forgetState = next;
  watchers.forEach((watcher) => watcher());
}

function watchForget(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}

/** Whether the device is forgetting its accounts right now, and what the last run did to each account. `report` is null before the first run. */
export function useForgetState(): ForgetState {
  return useSyncExternalStore(watchForget, () => forgetState);
}

async function forgetOne(account: DeviceAccount, open: OpenAccount | null): Promise<Omit<Forgotten, 'account'>> {
  let state: Awaited<ReturnType<typeof stateOf>>;
  try {
    state = await stateOf(account.id, (await loadKeys(account.id))?.signSecret);
  } catch (error) {
    return { what: 'failed', code: error instanceof ApiFailure ? error.code : 'unknown' };
  }
  // The server says closed and shows no statement that the account signed: the account and its keys stay.
  if (state === 'unproven') return { what: 'unproven' };
  if (state === 'open') {
    // Only a logged-in account can be closed: the closing takes its session, and the rule about held tasks takes its tasks.
    if (!open) return { what: 'open' };
    const result = await closeAccount(open);
    if (result.outcome === 'closed') return { what: 'closedNow' };
    return result.outcome === 'holds_tasks' ? { what: 'holds' } : { what: 'failed', code: result.code };
  }
  await forgetDeviceAccount(account.id);
  // The server has no session for an account it does not know or has closed.
  if (open) await open.endSession();
  return { what: state };
}

/**
 * Goes through the accounts of the device and removes each one that is not open on the server: one that the
 * server does not know, and one that is closed. The logged-in account, when it is open, is closed first, with
 * the rules of a closing. An open account that is not logged in is kept, and so is every account the server
 * gave no answer about. What happened to each account is then in the report of `useForgetState`.
 */
export async function forgetAccounts(open: OpenAccount | null): Promise<void> {
  setForgetState({ running: true, report: null });
  const report: Forgotten[] = [];
  try {
    for (const account of await deviceAccounts()) {
      report.push({ account, ...(await forgetOne(account, account.id === open?.session.account.id ? open : null)) });
    }
  } finally {
    setForgetState({ running: false, report });
  }
}
