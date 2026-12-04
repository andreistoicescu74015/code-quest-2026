// The tasks of the logged-in account: fetched from the server as ciphertext, then verified,
// decrypted and turned into their state here, on the device.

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
  whyNotHandOver,
  wrapInfo,
  wrapKey,
} from '@cq/protocol';
import type { Account, Body, TaskView } from '@cq/protocol';
import { createContext, use, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { ApiFailure, call } from '@/lib/api';
import type { OpenSession } from '@/lib/session';

/** How many times an event is made again for a new position when somebody else wrote first. */
const ATTEMPTS = 3;

type TasksValue = {
  /** The newest first. A task whose history fails verification is in the list too, marked as damaged. */
  tasks: TaskView[];
  /** The accounts that the tasks name, each one verified against its id. */
  accounts: Record<string, Account>;
  /** `loading` until the first answer, then `ready`, or `unreachable` when the server did not answer. */
  state: 'loading' | 'ready' | 'unreachable';
  /** The error code of the last failed call, for the interface to put into words. */
  failure: string | null;
  refresh: () => Promise<TaskView[]>;
  createTask: (fields: { title: string; description: string; deadline: number }) => Promise<string>;
  /** Hands a task over to an account. Refuses with the code `rule.<rejection>` when a rule of the task forbids it. */
  handOver: (taskId: string, target: Account) => Promise<void>;
};

const TasksContext = createContext<TasksValue | null>(null);

export function useTasks(): TasksValue {
  const value = use(TasksContext);
  if (!value) throw new Error('useTasks is used outside TasksProvider');
  return value;
}

export function TasksProvider({ session, children }: { session: OpenSession; children: ReactNode }) {
  const me = session.account;
  const [tasks, setTasks] = useState<TaskView[]>([]);
  const [accounts, setAccounts] = useState<Record<string, Account>>({ [me.id]: me });
  const [state, setState] = useState<TasksValue['state']>('loading');
  const [failure, setFailure] = useState<string | null>(null);
  // The unwrapped keys of the tasks. They live in memory only.
  const taskKeys = useRef(new Map<string, Uint8Array>());

  const refresh = async (): Promise<TaskView[]> => {
    try {
      const answer = await call('GET', '/v1/sync?cursor=0', SyncResponse, { token: session.token });

      // The server is not trusted for the keys it hands out: an account is used only if its bundle verifies.
      const known: Record<string, Account> = { [me.id]: me };
      for (const account of answer.accounts) if (isAccountValid(account)) known[account.id] = account;

      const views: TaskView[] = [];
      for (const task of answer.tasks) {
        let key = taskKeys.current.get(task.taskId);
        if (!key && task.wrap) {
          key = await unwrapKey(session.keys.boxSecret, fromB64u(task.wrap), wrapInfo(task.taskId, me.id)).catch(() => undefined);
          if (key) taskKeys.current.set(task.taskId, key);
        }
        // Without a key that opens it the task cannot be read, and readTask reports it as damaged.
        const view = readTask(task.taskId, task.events, key ?? new Uint8Array(32), (id) => known[id]?.signPub);
        // A task is listed for its participants. One whose history cannot be read is listed too, as damaged.
        if (view.creator === '' || view.participants.includes(me.id)) views.push(view);
      }
      views.sort((a, b) => b.createdAt - a.createdAt);

      setAccounts(known);
      setTasks(views);
      setState('ready');
      setFailure(null);
      return views;
    } catch (error) {
      setState('unreachable');
      setFailure(error instanceof ApiFailure ? error.code : 'unknown');
      throw error;
    }
  };

  useEffect(() => {
    refresh().catch(() => undefined);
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
      const grants = [];
      for (const recipient of recipients) {
        grants.push({ account: recipient.id, wrap: toB64u(await wrapKey(fromB64u(recipient.boxPub), taskKey, wrapInfo(taskId, recipient.id))) });
      }
      try {
        await call('POST', `/v1/tasks/${taskId}/events`, AppendResponse, { token: session.token, body: { event, grants } });
        await refresh();
        return;
      } catch (error) {
        if (!(error instanceof ApiFailure) || error.code !== 'stale_head') throw error;
        views = await refresh();
      }
    }
    throw new ApiFailure(409, 'stale_head', 'The task kept changing.');
  };

  const handOver: TasksValue['handOver'] = (taskId, target) =>
    append(taskId, async (task) => {
      // The key is wrapped only for an account whose key bundle verifies against its id.
      if (!isAccountValid(target)) throw new ApiFailure(0, 'bad_answer', 'The keys of the account fail verification.');
      const rejection = whyNotHandOver(task, me.id, [target.id]);
      if (rejection) throw new ApiFailure(0, `rule.${rejection}`, 'A rule of the task forbids this hand-over.');
      return { body: { type: 'handover', target: { kind: 'account', id: target.id } }, recipients: [target] };
    });

  return <TasksContext value={{ tasks, accounts, state, failure, refresh, createTask, handOver }}>{children}</TasksContext>;
}
