// Who is using the application right now: registration, login, logout, and the session kept between starts.

import {
  Account,
  accountIdOf,
  authKeyOf,
  ChallengeResponse,
  isAccountValid,
  keysMatchAccount,
  makeBundle,
  newBoxKeyPair,
  newSigningKeyPair,
  SessionResponse,
  signLogin,
} from '@cq/protocol';
import type { AccountKeys } from '@cq/protocol';
import { createContext, use, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { ApiFailure, call } from '@/lib/api';
import { deviceAccounts, loadKeys, saveDeviceAccount } from '@/lib/device';
import { addLogEntry } from '@/lib/log';
import { readStored, writeStored } from '@/lib/store';
import { readSession, writeSession } from '@/platform/session';

export type OpenSession = { account: Account; token: string; keys: AccountKeys };

type SessionValue = {
  /** `undefined` while the stored session is being read, `null` when nobody is logged in. */
  session: OpenSession | null | undefined;
  register: (username: string, displayName: string, password: string) => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

const SessionContext = createContext<SessionValue | null>(null);

export function useSession(): SessionValue {
  const value = use(SessionContext);
  if (!value) throw new Error('useSession is used outside SessionProvider');
  return value;
}

/**
 * Wraps a screen that is shown only to a logged-in user and hands it the open session.
 * At logout the screen can be drawn once more before it is removed. It then draws nothing.
 */
export function withSession(Content: (props: { session: OpenSession }) => ReactNode) {
  return function ScreenWithSession() {
    const { session } = useSession();
    return session ? <Content session={session} /> : null;
  };
}

/**
 * The server is trusted for nothing it says about an account: the id has to be the fingerprint
 * of the signing key, the bundle has to be signed by it, and it has to be the account of our keys.
 */
function checkedSession(answer: SessionResponse, keys: AccountKeys): OpenSession {
  if (!isAccountValid(answer.account) || !keysMatchAccount(keys, answer.account)) {
    throw new ApiFailure(0, 'bad_answer', 'The server answered with an account that is not the one of this device.');
  }
  return { account: answer.account, token: answer.token, keys };
}

/**
 * Keeps the session for the next start. The secret part, the token, goes to the storage for secrets, which on the
 * phone is meant for small values. The account is public and its key bundle is over 1 KB long, so it is kept
 * with the other data of the account.
 */
async function remember(session: OpenSession): Promise<void> {
  await writeStored(session.account.id, 'account', session.account);
  await writeSession(JSON.stringify({ token: session.token, accountId: session.account.id }));
}

async function restore(): Promise<OpenSession | null> {
  const stored = await readSession();
  if (!stored) return null;
  const { token, accountId } = JSON.parse(stored) as { token?: string; accountId?: string };
  if (!token || !accountId) return null;
  const keys = await loadKeys(accountId);
  // The stored account is checked like one that comes from the server: it has to be the account of these keys.
  const kept = Account.safeParse(await readStored(accountId, 'account'));
  if (!keys || !kept.success || !isAccountValid(kept.data) || !keysMatchAccount(keys, kept.data)) return null;
  const account = kept.data;
  try {
    // Asks the server whether the session still stands. Without the server, the stored one is kept.
    await call('GET', '/v1/me', Account, { token });
  } catch (error) {
    if (error instanceof ApiFailure && error.status === 401) return null;
  }
  return { account, token, keys };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<OpenSession | null | undefined>(undefined);

  useEffect(() => {
    restore().then(setSession, () => setSession(null));
  }, []);

  const value: SessionValue = {
    session,

    async register(username, displayName, password) {
      // The keys are made here, on the device, and only their public halves are sent.
      const signing = newSigningKeyPair();
      const box = await newBoxKeyPair();
      const keys = { signSecret: signing.secretKey, boxSecret: box.secretKey };
      const bundle = makeBundle({ username, displayName, kind: 'person' }, signing, box, Date.now());
      const answer = await call('POST', '/v1/auth/register', SessionResponse, { body: { bundle, authKey: authKeyOf(username, password) } });
      const opened = checkedSession(answer, keys);
      await saveDeviceAccount({ id: accountIdOf(signing.publicKey), username, displayName }, keys);
      await remember(opened);
      void addLogEntry(opened.account.id, { kind: 'register' });
      setSession(opened);
    },

    async login(username, password) {
      const known = (await deviceAccounts()).find((account) => account.username === username);
      const keys = known && (await loadKeys(known.id));
      if (!keys) throw new ApiFailure(0, 'no_keys_on_device', 'This device does not hold the keys of this account.');
      const { challenge } = await call('POST', '/v1/auth/challenge', ChallengeResponse, { body: { username } });
      const answer = await call('POST', '/v1/auth/login', SessionResponse, {
        body: { username, authKey: authKeyOf(username, password), challenge, sig: signLogin(username, challenge, keys.signSecret) },
      });
      const opened = checkedSession(answer, keys);
      await remember(opened);
      void addLogEntry(opened.account.id, { kind: 'login' });
      setSession(opened);
    },

    async logout() {
      if (session) {
        await call('POST', '/v1/auth/logout', null, { token: session.token }).catch(() => undefined);
        // Waited for, so that the entry is stored before whoever logs the account out goes on:
        // the self-test screen then removes everything the device keeps for its accounts.
        await addLogEntry(session.account.id, { kind: 'logout' });
      }
      await writeSession(null);
      setSession(null);
    },
  };

  return <SessionContext value={value}>{children}</SessionContext>;
}
