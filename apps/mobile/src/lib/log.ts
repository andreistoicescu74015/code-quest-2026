// The log of a device: what the user of an account did here, and every check that failed here.
// It is a record for that user and has no protection against them. An entry holds a time, a kind,
// ids, and a position and a reason code where they apply. It never holds a title, a description,
// a note or a name: the screen looks those up when it draws the entry.

import type { Damage, Rejection } from '@cq/protocol';

import type { GroupFault } from '@/lib/groups';
import { readStored, writeStored } from '@/lib/store';

/** The log keeps its newest entries and drops the rest, because the storage of a phone application is small. */
const MOST_ENTRIES = 200;

/**
 * At most this many `check.account` entries are kept, the newest. A hostile server can send hundreds of
 * accounts whose key bundles fail verification; without this cap they would push every other entry,
 * among them the trace of an earlier attack, out of the log.
 */
const MOST_CHECK_ACCOUNT = 20;

const LOG = 'log';

/** What an entry records, without its time. A kind that starts with `check.` is a check that failed on the device. */
export type Logged =
  | { kind: 'register' | 'login' | 'logout' | 'reload' }
  | { kind: 'task.create' | 'task.complete'; taskId: string }
  // `accountId` is the account that was given the task.
  | { kind: 'task.handover'; taskId: string; accountId: string }
  // `groupId` is the group that was given the task.
  | { kind: 'task.handover.group'; taskId: string; groupId: string }
  // A roster that the server sent for the group `groupId` and that this device refused.
  | { kind: 'check.roster'; groupId: string; reason: GroupFault }
  // An action that a rule of the task refused before anything was sent.
  | { kind: 'refused'; taskId: string; reason: Rejection }
  // An account that the server sent and whose key bundle does not verify. `accountId` is the id the server gave.
  | { kind: 'check.account'; accountId: string }
  // The server showed an account under a user name that this device first saw with another account.
  // `accountId` is the id shown now, `knownId` the id this device knows for that name.
  | { kind: 'check.name'; accountId: string; knownId: string }
  // A task whose history stopped being trusted at position `seq`.
  | { kind: 'check.damage'; taskId: string; seq: number; reason: Damage }
  // An event that is intact and broke a rule, written by `accountId` at position `seq`.
  | { kind: 'check.rejected'; taskId: string; seq: number; accountId: string; reason: Rejection };

/**
 * A stored entry. `at` is when the check was first recorded. A failed check that is found again keeps its one
 * entry: `times` counts how often it has failed and `lastAt` is when it failed last. Both are absent until a
 * check has failed more than once.
 */
export type LogEntry = Logged & { at: number; times?: number; lastAt?: number };

/** Every field that says what an entry records. An entry has the ones of its kind. */
type Fields = { kind: string; taskId?: string; accountId?: string; groupId?: string; seq?: number; reason?: string };

/** Whether two entries record the same thing, whatever their times. */
const same = (a: Fields, b: Fields): boolean =>
  a.kind === b.kind && a.taskId === b.taskId && a.accountId === b.accountId && a.groupId === b.groupId && a.seq === b.seq && a.reason === b.reason;

// The addition that runs now for each account, or the last one that ran. Reading the stored list and writing
// it back is not one step, so an addition starts when the one before it has ended and writes over no entry.
const turns = new Map<string, Promise<void>>();

const watchers = new Set<() => void>();

/** Calls `watcher` each time an entry has been stored, until the function it returns is called. */
export function watchLog(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}

/** Keeps at most `MOST_CHECK_ACCOUNT` entries of kind `check.account`, the newest, and every other entry. */
function capCheckAccount(entries: LogEntry[]): LogEntry[] {
  let kept = 0;
  return entries.filter((entry) => {
    if (entry.kind !== 'check.account') return true;
    kept += 1;
    return kept <= MOST_CHECK_ACCOUNT;
  });
}

/**
 * Adds an entry to the log of an account, with the time of the call. A failed check that the log already
 * holds, with the same ids, position and reason, is not stored a second time: instead its one entry counts
 * the repeat and moves to the front, so a check that is found again at every start does not fill the log but
 * still shows how often and how recently it failed. The synchronization reads everything once more at each
 * start and at each reload, and finds such a check each time.
 * The promise ends when the entry is stored. It never fails: an entry that cannot be stored is lost,
 * and whatever was being recorded goes on.
 */
export function addLogEntry(accountId: string, logged: Logged): Promise<void> {
  const at = Date.now();
  const turn = (turns.get(accountId) ?? Promise.resolve())
    .then(async () => {
      const entries = await readLog(accountId);
      let next: LogEntry[];
      const held = logged.kind.startsWith('check.') ? entries.findIndex((entry) => same(entry, logged)) : -1;
      if (held >= 0) {
        // The same check failed again: keep its first-seen time, count the repeat, note when, and make it the newest.
        const found = entries[held];
        const updated: LogEntry = { ...found, times: (found.times ?? 1) + 1, lastAt: at };
        next = [updated, ...entries.slice(0, held), ...entries.slice(held + 1)];
      } else {
        next = [{ ...logged, at }, ...entries];
      }
      await writeStored(accountId, LOG, capCheckAccount(next).slice(0, MOST_ENTRIES));
      watchers.forEach((watcher) => watcher());
    })
    .catch(() => undefined);
  turns.set(accountId, turn);
  return turn;
}

/** The log of an account, the newest entry first. */
export async function readLog(accountId: string): Promise<LogEntry[]> {
  return (await readStored<LogEntry[]>(accountId, LOG)) ?? [];
}
