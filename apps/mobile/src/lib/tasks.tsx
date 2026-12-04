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
  wrapInfo,
  wrapKey,
} from '@cq/protocol';
import type { Account, TaskView } from '@cq/protocol';
import { createContext, use, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { ApiFailure, call } from '@/lib/api';
import type { OpenSession } from '@/lib/session';

type TasksValue = {
  /** The newest first. A task whose history fails verification is in the list too, marked as damaged. */
  tasks: TaskView[];
  /** The accounts that the tasks name, each one verified against its id. */
  accounts: Record<string, Account>;
  /** `loading` until the first answer, then `ready`, or `unreachable` when the server did not answer. */
  state: 'loading' | 'ready' | 'unreachable';
  /** The error code of the last failed call, for the interface to put into words. */
  failure: string | null;
  refresh: () => Promise<void>;
  createTask: (fields: { title: string; description: string; deadline: number }) => Promise<string>;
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

  const refresh = async (): Promise<void> => {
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
        views.push(readTask(task.taskId, task.events, key ?? new Uint8Array(32), (id) => known[id]?.signPub));
      }
      views.sort((a, b) => b.createdAt - a.createdAt);

      setAccounts(known);
      setTasks(views);
      setState('ready');
      setFailure(null);
    } catch (error) {
      setState('unreachable');
      setFailure(error instanceof ApiFailure ? error.code : 'unknown');
    }
  };

  useEffect(() => {
    void refresh();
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

  return <TasksContext value={{ tasks, accounts, state, failure, refresh, createTask }}>{children}</TasksContext>;
}
