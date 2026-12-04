// The tasks of the logged-in account: fetched from the server as ciphertext, then verified,
// decrypted and turned into their state here, on the device. The notices of the inbox are
// raised here too, from the same events, and the log of the device is written from here:
// what the account did to its tasks and what the verification found wrong.

import {
  AppendResponse,
  fromB64u,
  isAccountValid,
  NO_PREVIOUS_EVENT,
  randomBytes,
  readTask,
  sealEvent,
  SyncResponse,
  toB64u,
  unwrapKey,
  whyNotComplete,
  recipientsInGroup,
  whyNotHandOver,
  wrapInfo,
  wrapKey,
} from '@cq/protocol';
import type { Account, Body, HistoryItem, Rejection, StoredEvent, TaskView } from '@cq/protocol';
import { createContext, use, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { t } from '@/i18n/strings';
import { ApiFailure, call } from '@/lib/api';
import { addLogEntry } from '@/lib/log';
import type { Logged } from '@/lib/log';
import { openChannel } from '@/lib/realtime';
import { readGroups } from '@/lib/groups';
import type { OpenSession } from '@/lib/session';
import { readStored, writeStored } from '@/lib/store';
import { prepareNotices, showNotice } from '@/platform/notify';

/** How many times an event is made again for a new position when somebody else wrote first. */
const ATTEMPTS = 3;

/** The inbox keeps its newest notices and drops the rest, because the storage of a phone application is small. */
const MOST_NOTICES = 100;

/** Something the account is told about: a task it received, or a task it takes part in that somebody else completed. */
export type Notice = {
  /** The id of the task and the position of the event, joined by a dot. An event raises one notice. */
  id: string;
  taskId: string;
  seq: number;
  kind: 'received' | 'completed';
  /** The author of the event. */
  by: string;
  /** The time the author wrote in the event. */
  at: number;
  read: boolean;
};

/** A notice together with the place of its event in the synchronization order, which says which notice is newer. */
type Raised = { changeId: number; notice: Notice };

type TasksValue = {
  /** The newest first. A task whose history fails verification is in the list too, marked as damaged. */
  tasks: TaskView[];
  /** The accounts that the tasks name, each one verified against its id. */
  accounts: Record<string, Account>;
  /** `loading` until the first answer, then `ready`, or `unreachable` when the server did not answer. */
  state: 'loading' | 'ready' | 'unreachable';
  /** The error code of the last failed call, for the interface to put into words. */
  failure: string | null;
  /** Asks the server for what is new and adds it to what is held. */
  refresh: () => Promise<TaskView[]>;
  /** Forgets what is held and reads everything again, so that every event is fetched and verified once more. */
  reload: () => Promise<TaskView[]>;
  createTask: (fields: { title: string; description: string; deadline: number }) => Promise<string>;
  /** Hands a task over to an account. Refuses with the code `rule.<rejection>` when a rule of the task forbids it. */
  handOver: (taskId: string, target: Account) => Promise<void>;
  /**
   * Hands a task over to a group, with the newest roster of it that this device can verify. `version` is the version
   * whose recipients the user saw: when the roster is another one by now, it refuses with `roster_changed`.
   */
  handOverToGroup: (taskId: string, groupId: string, version: number) => Promise<void>;
  /** Completes a task, with a note for the other participants that may be empty. Refuses with `rule.<rejection>`, as handOver does. */
  complete: (taskId: string, note: string) => Promise<void>;
  /** The notices of the account, the newest first. */
  inbox: Notice[];
  /** How many of the notices are not read yet. */
  unread: number;
  markRead: (id: string) => void;
  markAllRead: () => void;
  /** The newest notice, for as long as it is shown over the screens. */
  banner: Notice | null;
  dismissBanner: () => void;
  /** Whether the real-time channel is connected. */
  live: boolean;
};

const TasksContext = createContext<TasksValue | null>(null);

export function useTasks(): TasksValue {
  const value = use(TasksContext);
  if (!value) throw new Error('useTasks is used outside TasksProvider');
  return value;
}

/** The display name of an account, or the start of its id while its key bundle is not on this device. */
export function displayNameOf(accountId: string, accounts: Record<string, Account>): string {
  return accounts[accountId]?.displayName ?? accountId.slice(0, 8);
}

/**
 * The notices that the events of one task, as an answer of the server brought them, raise for an account.
 * `added` holds the items that reading those events added to the history. An event that the device had
 * read before, one that failed an integrity check, and every event after such a failure has no item
 * and raises nothing. `seen` is the highest changeId that was already turned into notices.
 */
function noticesOf(view: TaskView, events: StoredEvent[], added: HistoryItem[], myId: string, seen: number): Raised[] {
  // Only a participant is told about a task.
  if (!view.participants.includes(myId)) return [];
  const raised: Raised[] = [];
  added.forEach((item) => {
    // The event that was read at this position is the first one the answer holds for it.
    const changeId = events.find((event) => event.seq === item.seq)?.changeId;
    // Nothing for what was announced before, for what this account wrote itself, or for an event that broke a rule.
    if (changeId === undefined || changeId <= seen || item.author === myId || item.rejected) return;
    let kind: Notice['kind'];
    if (item.body.type === 'handover' && item.recipients.includes(myId)) kind = 'received';
    else if (item.body.type === 'complete') kind = 'completed';
    else return;
    raised.push({ changeId, notice: { id: `${view.taskId}.${item.seq}`, taskId: view.taskId, seq: item.seq, kind, by: item.author, at: item.createdAt, read: false } });
  });
  return raised;
}

export function TasksProvider({ session, children }: { session: OpenSession; children: ReactNode }) {
  const me = session.account;
  const [tasks, setTasks] = useState<TaskView[]>([]);
  const [accounts, setAccounts] = useState<Record<string, Account>>({ [me.id]: me });
  const [state, setState] = useState<TasksValue['state']>('loading');
  const [failure, setFailure] = useState<string | null>(null);
  const [inbox, setInbox] = useState<Notice[]>([]);
  const [banner, setBanner] = useState<Notice | null>(null);
  const [live, setLive] = useState(false);
  // The unwrapped keys of the tasks. They live in memory only.
  const taskKeys = useRef(new Map<string, Uint8Array>());
  // What this run of the application has synchronized so far: the highest changeId it was answered with,
  // the state of each task and the verified accounts. The next synchronization asks only for what follows.
  const cursor = useRef(0);
  const states = useRef(new Map<string, TaskView>());
  const known = useRef<Record<string, Account>>({ [me.id]: me });
  // The synchronization that runs now, or the last one that ran. The next one starts when it ends.
  const turn = useRef<Promise<unknown>>(Promise.resolve());
  // The highest changeId already turned into notices, as stored for the account. Null until its first synchronization on this device.
  const seen = useRef<number | null>(null);
  // The inbox as it is stored. A synchronization reads it here, because it can run long after the render that started it.
  const notices = useRef<Notice[]>([]);
  // False once the account has logged out. A synchronization can still be verifying signatures at that moment.
  const open = useRef(true);

  /** Stores a value for this account. A write that fails loses nothing of this run: the value is still in memory. */
  const keep = (name: string, value: unknown) => void writeStored(me.id, name, value).catch(() => undefined);

  /** Adds an entry to the log of the device, unless the account has left: nothing is stored for it any more. */
  const record = (logged: Logged) => {
    if (open.current) void addLogEntry(me.id, logged);
  };

  /** Replaces the inbox: for the screens, for the next synchronization and in storage. */
  const putInbox = (next: Notice[]) => {
    notices.current = next;
    setInbox(next);
    keep('inbox', next);
  };

  /** Puts new notices at the top of the inbox, shows the newest over the screens and raises one system notification for all of them. */
  const announce = (raised: Raised[], names: Record<string, Account>) => {
    // An event raises one notice, also when an answer of the server brings it twice.
    const fresh: Notice[] = [];
    for (const { notice } of raised.sort((a, b) => b.changeId - a.changeId)) {
      if (![...notices.current, ...fresh].some((held) => held.id === notice.id)) fresh.push(notice);
    }
    if (fresh.length === 0) return;
    putInbox([...fresh, ...notices.current].slice(0, MOST_NOTICES));
    setBanner(fresh[0]);
    // The notification names the person and never the task, because it can be read on a locked screen.
    if (fresh.length === 1) {
      const { kind, by } = fresh[0];
      void showNotice(t(`notice.${kind}.title`), t(`notice.${kind}.body`, { name: displayNameOf(by, names) }));
    } else {
      void showNotice(t('notice.several.title'), t('notice.several.body', { count: fresh.length }));
    }
  };

  /** One synchronization: asks for what is newer than the cursor, verifies it and adds it to what is held. */
  const synchronize = async (): Promise<TaskView[]> => {
    try {
      const answer = await call('GET', `/v1/sync?cursor=${cursor.current}`, SyncResponse, { token: session.token });

      // The server is not trusted for the keys it hands out: an account is used only if its bundle verifies.
      const nowKnown = { ...known.current };
      for (const account of answer.accounts) {
        if (isAccountValid(account)) nowKnown[account.id] = account;
        else record({ kind: 'check.account', accountId: account.id });
      }

      const nowStates = new Map(states.current);
      const raised: Raised[] = [];
      for (const task of answer.tasks) {
        let key = taskKeys.current.get(task.taskId);
        if (!key && task.wrap) {
          key = await unwrapKey(session.keys.boxSecret, fromB64u(task.wrap), wrapInfo(task.taskId, me.id)).catch(() => undefined);
          if (key) taskKeys.current.set(task.taskId, key);
        }
        // The state that is held for the task is always the starting point, whatever the answer looks like:
        // readTask skips what this device has verified and never replaces it. A server that sends an older
        // history again, with or without a wrapped key, therefore cannot take a verified event back.
        const previous = nowStates.get(task.taskId);
        // Without a key that opens it the task cannot be read, and readTask reports it as damaged. The stand-in is drawn
        // at random: under a fixed one, such as 32 zero bytes, anyone could encrypt a task that opens here with no key unwrapped.
        const view = readTask(task.taskId, task.events, key ?? randomBytes(32), (id) => nowKnown[id]?.signPub, previous);
        nowStates.set(task.taskId, view);
        const added = view.history.slice(previous?.history.length ?? 0);
        // What this reading found wrong goes to the log: each event that broke a rule, and the position where the history stopped being trusted.
        for (const item of added) {
          if (item.rejected) record({ kind: 'check.rejected', taskId: task.taskId, seq: item.seq, accountId: item.author, reason: item.rejected });
        }
        if (view.damage && !previous?.damage) record({ kind: 'check.damage', taskId: task.taskId, seq: view.damage.seq, reason: view.damage.reason });
        // The first synchronization of the account on this device is the baseline: it raises no notice.
        if (seen.current !== null) {
          raised.push(...noticesOf(view, task.events, added, me.id, seen.current));
        }
      }

      // The account left while this ran: nothing is kept, shown or stored for it any more.
      if (!open.current) return [];

      // Nothing is kept before the whole answer is merged: after a failure, the next synchronization asks for the same events again.
      known.current = nowKnown;
      states.current = nowStates;
      cursor.current = answer.cursor;

      // A task is listed for its participants. One whose history cannot be read is listed too, as damaged.
      const listed = [...nowStates.values()].filter((view) => view.creator === '' || view.participants.includes(me.id));
      listed.sort((a, b) => b.createdAt - a.createdAt);

      setAccounts(nowKnown);
      setTasks(listed);
      setState('ready');
      setFailure(null);
      announce(raised, nowKnown);
      if (seen.current !== answer.cursor) {
        seen.current = answer.cursor;
        keep('seen', answer.cursor);
      }
      return listed;
    } catch (error) {
      setState('unreachable');
      setFailure(error instanceof ApiFailure ? error.code : 'unknown');
      throw error;
    }
  };

  /** Runs one piece of work at a time: a call made while another runs waits for it and then does its own, because signals come in bursts. */
  const inTurn = <T,>(work: () => Promise<T>): Promise<T> => {
    const result = turn.current.then(work);
    turn.current = result.catch(() => undefined);
    return result;
  };

  const refresh = (): Promise<TaskView[]> => inTurn(synchronize);

  // This is how a user sees a history that was changed on the server: an event that was verified once is not asked for again otherwise.
  const reload = (): Promise<TaskView[]> =>
    inTurn(async () => {
      cursor.current = 0;
      states.current = new Map();
      // The keys are unwrapped again as well: one that came with a forged wrap would keep its task unreadable.
      taskKeys.current = new Map();
      const listed = await synchronize();
      // Recorded once the server has answered: a reload that failed read nothing again.
      record({ kind: 'reload' });
      return listed;
    });

  useEffect(() => {
    let current = true;
    let close: (() => void) | undefined;
    const start = async () => {
      // What is stored is read first, and takes its turn like a synchronization, so that none can start before both values are there.
      await inTurn(async () => {
        seen.current = await readStored<number>(me.id, 'seen');
        const stored = await readStored<Notice[]>(me.id, 'inbox');
        if (stored) {
          notices.current = stored;
          setInbox(stored);
        }
      }).catch(() => undefined);
      if (!current) return;
      // Not waited for: on the phone it ends when the user answers the permission question, and the tasks do not depend on the answer.
      void prepareNotices();
      void refresh().catch(() => undefined);
      close = openChannel(session.token, () => void refresh().catch(() => undefined), setLive);
    };
    open.current = true;
    void start();
    return () => {
      current = false;
      open.current = false;
      close?.();
    };
    // Runs once for this account: the provider is created again when another account logs in.
  }, []);

  const createTask: TasksValue['createTask'] = async (fields) => {
    // The key of the task is made here and never leaves the device unwrapped.
    const taskId = toB64u(randomBytes(16));
    const taskKey = randomBytes(32);
    const event = sealEvent(
      { taskId, seq: 0, prev: NO_PREVIOUS_EVENT, author: me.id, createdAt: Date.now(), recipients: [me.id] },
      { type: 'create', ...fields },
      taskKey,
      session.keys.signSecret,
    );
    // Wrapped for the creator's own key, so that the task can be opened again in a later session.
    const wrap = toB64u(await wrapKey(fromB64u(me.boxPub), taskKey, wrapInfo(taskId, me.id)));
    await call('POST', '/v1/tasks', AppendResponse, { token: session.token, body: { event, grants: [{ account: me.id, wrap }] } });
    taskKeys.current.set(taskId, taskKey);
    record({ kind: 'task.create', taskId });
    await refresh();
    return taskId;
  };

  /**
   * Writes an event at the end of a task. `prepare` looks at the newest state and says what to write,
   * or throws when the rules of the task do not allow it. When somebody else wrote first, the server
   * answers `stale_head`: the state is read again and the event is made again for the new position.
   */
  const append = async (
    taskId: string,
    prepare: (task: TaskView, taskKey: Uint8Array) => Promise<{ body: Body; recipients: Account[] }>,
  ): Promise<void> => {
    let views = await refresh();
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const task = views.find((candidate) => candidate.taskId === taskId);
      const taskKey = taskKeys.current.get(taskId);
      if (!task?.head || !taskKey) throw new ApiFailure(0, 'not_found', 'The task is not on this device.');
      // Nothing is written on top of a history that does not verify.
      if (task.damage) throw new ApiFailure(0, 'task_damaged', 'The history of the task fails verification.');

      const { body, recipients } = await prepare(task, taskKey);
      const event = sealEvent(
        { taskId, seq: task.head.seq + 1, prev: task.head.hash, author: me.id, createdAt: Date.now(), recipients: recipients.map((account) => account.id) },
        body,
        taskKey,
        session.keys.signSecret,
      );
      // The server keeps one wrapped key for an account in a task, the one that came with the first event that named
      // the account, also when every client rejected that event. It refuses a second one, so none is made for a
      // recipient that an earlier event of the history names.
      const holdsKey = new Set(task.history.flatMap((item) => item.recipients));
      const grants = [];
      for (const recipient of recipients) {
        if (holdsKey.has(recipient.id)) continue;
        grants.push({ account: recipient.id, wrap: toB64u(await wrapKey(fromB64u(recipient.boxPub), taskKey, wrapInfo(taskId, recipient.id))) });
      }
      try {
        await call('POST', `/v1/tasks/${taskId}/events`, AppendResponse, { token: session.token, body: { event, grants } });
        // Recorded as soon as the server has the event: the synchronization that follows can fail without undoing it.
        if (body.type === 'handover' && body.target.kind === 'group') record({ kind: 'task.handover.group', taskId, groupId: body.target.id });
        else record(body.type === 'handover' ? { kind: 'task.handover', taskId, accountId: body.target.id } : { kind: 'task.complete', taskId });
        await refresh();
        return;
      } catch (error) {
        if (!(error instanceof ApiFailure) || error.code !== 'stale_head') throw error;
        views = await refresh();
      }
    }
    throw new ApiFailure(409, 'stale_head', 'The task kept changing.');
  };

  /** The failure of an action that a rule of the task forbids. Nothing was sent, and the log of the device says so. */
  const refusal = (taskId: string, rejection: Rejection, message: string): ApiFailure => {
    record({ kind: 'refused', taskId, reason: rejection });
    return new ApiFailure(0, `rule.${rejection}`, message);
  };

  const handOver: TasksValue['handOver'] = (taskId, target) =>
    append(taskId, async (task) => {
      // The key is wrapped only for an account whose key bundle verifies against its id.
      if (!isAccountValid(target)) throw new ApiFailure(0, 'bad_answer', 'The keys of the account fail verification.');
      const rejection = whyNotHandOver(task, me.id, [target.id]);
      if (rejection) throw refusal(taskId, rejection, 'A rule of the task forbids this hand-over.');
      return { body: { type: 'handover', target: { kind: 'account', id: target.id } }, recipients: [target] };
    });

  const handOverToGroup: TasksValue['handOverToGroup'] = (taskId, groupId, version) =>
    append(taskId, async (task) => {
      // The groups are read from the server right before the hand-over is made, so that it carries the newest roster
      // this device can verify, and never one that the device itself knows to be replaced.
      const { groups, accounts: named } = await readGroups(session);
      const group = groups.find((candidate) => candidate.signed.roster.groupId === groupId);
      if (!group || group.fault) throw new ApiFailure(0, 'group_unusable', 'The roster of the group is refused on this device.');
      const { roster } = group.signed;
      // The user confirmed the recipients of one version. Another version can name other accounts.
      if (roster.version !== version) throw new ApiFailure(0, 'roster_changed', 'The roster of the group changed.');
      const members = recipientsInGroup(task, roster);
      const rejection = whyNotHandOver(task, me.id, members);
      if (rejection) throw refusal(taskId, rejection, 'A rule of the task forbids this hand-over.');
      // The key is wrapped only for accounts whose key bundles came with the groups and verify against their ids.
      const recipients = members.map((member) => named[member]);
      if (recipients.some((recipient) => recipient === undefined)) throw new ApiFailure(0, 'bad_answer', 'The keys of a member fail verification.');
      // The server refuses a wrapped key for a closed account, so nothing is sent.
      if (recipients.some((recipient) => recipient.closed)) throw new ApiFailure(0, 'recipient_closed', 'A member who would receive the task is a closed account.');
      return { body: { type: 'handover', target: { kind: 'group', id: groupId, roster: group.signed } }, recipients };
    });

  const complete: TasksValue['complete'] = (taskId, note) =>
    append(taskId, async (task) => {
      const rejection = whyNotComplete(task, me.id);
      if (rejection) throw refusal(taskId, rejection, 'A rule of the task forbids this completion.');
      const text = note.trim();
      // A completion gives the task to nobody, so it brings no wrapped key.
      return { body: text === '' ? { type: 'complete' } : { type: 'complete', note: text }, recipients: [] };
    });

  const markRead: TasksValue['markRead'] = (id) => putInbox(notices.current.map((notice) => (notice.id === id ? { ...notice, read: true } : notice)));
  const markAllRead: TasksValue['markAllRead'] = () => putInbox(notices.current.map((notice) => ({ ...notice, read: true })));

  const value: TasksValue = {
    tasks,
    accounts,
    state,
    failure,
    refresh,
    reload,
    createTask,
    handOver,
    handOverToGroup,
    complete,
    inbox,
    unread: inbox.filter((notice) => !notice.read).length,
    markRead,
    markAllRead,
    banner,
    dismissBanner: () => setBanner(null),
    live,
  };
  return <TasksContext value={value}>{children}</TasksContext>;
}
