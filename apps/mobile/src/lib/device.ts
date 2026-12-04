// The accounts registered on this device and their private keys.
// Every stored name starts with "cq." and, for what belongs to one account, carries the id of that account.

import { fromB64u, toB64u } from '@cq/protocol';
import type { AccountKeys } from '@cq/protocol';

import { forgetStored } from '@/lib/store';
import { deleteSecret, getSecret, setSecret } from '@/platform/keystore';

/** What the login screen needs to know about an account without asking the server. */
export type DeviceAccount = { id: string; username: string; displayName: string };

const ACCOUNTS = 'cq.accounts';
const keysName = (accountId: string): string => `cq.keys.${accountId}`;

export async function deviceAccounts(): Promise<DeviceAccount[]> {
  const stored = await getSecret(ACCOUNTS);
  return stored ? (JSON.parse(stored) as DeviceAccount[]) : [];
}

/** Keeps the private keys of an account on this device. They are not sent anywhere. */
export async function saveDeviceAccount(account: DeviceAccount, keys: AccountKeys): Promise<void> {
  await setSecret(keysName(account.id), JSON.stringify({ signSecret: toB64u(keys.signSecret), boxSecret: toB64u(keys.boxSecret) }));
  const others = (await deviceAccounts()).filter((other) => other.id !== account.id);
  await setSecret(ACCOUNTS, JSON.stringify([...others, account]));
}

export async function loadKeys(accountId: string): Promise<AccountKeys | null> {
  const stored = await getSecret(keysName(accountId));
  if (!stored) return null;
  const { signSecret, boxSecret } = JSON.parse(stored) as { signSecret: string; boxSecret: string };
  return { signSecret: fromB64u(signSecret), boxSecret: fromB64u(boxSecret) };
}

/** Removes every account from this device, with its keys, its inbox and its log. The accounts cannot be used again afterwards. */
export async function forgetDevice(): Promise<void> {
  for (const account of await deviceAccounts()) {
    await deleteSecret(keysName(account.id));
    await forgetStored(account.id);
  }
  await deleteSecret(ACCOUNTS);
}
