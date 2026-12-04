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

/** Deletes the private keys of an account and everything stored under its id. Its entry in the list of accounts is not touched. */
async function deleteKept(accountId: string): Promise<void> {
  await deleteSecret(keysName(accountId));
  await forgetStored(accountId);
}

/**
 * Keeps the private keys of an account that was just registered on this device. They are not sent anywhere.
 * An older account of the device with the same user name is removed, with its keys and what is stored under
 * its id. The server accepted the name again, so it no longer knows the older account, and a login, which
 * finds the keys by the user name, would otherwise sign with the old ones and be refused for good.
 */
export async function saveDeviceAccount(account: DeviceAccount, keys: AccountKeys): Promise<void> {
  await setSecret(keysName(account.id), JSON.stringify({ signSecret: toB64u(keys.signSecret), boxSecret: toB64u(keys.boxSecret) }));
  const others = (await deviceAccounts()).filter((other) => other.id !== account.id);
  for (const older of others.filter((other) => other.username === account.username)) await deleteKept(older.id);
  await setSecret(ACCOUNTS, JSON.stringify([...others.filter((other) => other.username !== account.username), account]));
}

export async function loadKeys(accountId: string): Promise<AccountKeys | null> {
  const stored = await getSecret(keysName(accountId));
  if (!stored) return null;
  const { signSecret, boxSecret } = JSON.parse(stored) as { signSecret: string; boxSecret: string };
  return { signSecret: fromB64u(signSecret), boxSecret: fromB64u(boxSecret) };
}

/** Removes one account from this device: its keys, everything stored under its id, and its entry in the list of accounts. The account cannot be used again afterwards. */
export async function forgetDeviceAccount(accountId: string): Promise<void> {
  await deleteKept(accountId);
  const others = (await deviceAccounts()).filter((other) => other.id !== accountId);
  if (others.length === 0) await deleteSecret(ACCOUNTS);
  else await setSecret(ACCOUNTS, JSON.stringify(others));
}
