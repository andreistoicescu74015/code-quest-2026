// What the application keeps for one account between starts, in AsyncStorage.
// The name of every entry carries the id of the account, so two accounts on one phone,
// or in two tabs of one browser, never share an entry.

import AsyncStorage from '@react-native-async-storage/async-storage';

const keyOf = (accountId: string, name: string): string => `cq.${accountId}.${name}`;

/** The value kept under a name, or null when there is none or the stored text does not parse. */
export async function readStored<T>(accountId: string, name: string): Promise<T | null> {
  const stored = await AsyncStorage.getItem(keyOf(accountId, name));
  if (stored === null) return null;
  try {
    return JSON.parse(stored) as T;
  } catch {
    return null;
  }
}

export async function writeStored(accountId: string, name: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(keyOf(accountId, name), JSON.stringify(value));
}

/** Removes everything kept for an account. */
export async function forgetStored(accountId: string): Promise<void> {
  const prefix = keyOf(accountId, '');
  const names = (await AsyncStorage.getAllKeys()).filter((name) => name.startsWith(prefix));
  await AsyncStorage.multiRemove(names);
}
