// The open session on the phone: one at a time, in the secure storage of the device.

import * as SecureStore from 'expo-secure-store';

const NAME = 'cq.session';

export async function readSession(): Promise<string | null> {
  return SecureStore.getItemAsync(NAME);
}

export async function writeSession(value: string | null): Promise<void> {
  if (value === null) await SecureStore.deleteItemAsync(NAME);
  else await SecureStore.setItemAsync(NAME, value);
}
