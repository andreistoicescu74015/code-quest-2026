// Secrets on the phone: expo-secure-store keeps each value encrypted with a key held in the Android Keystore.
// A name may hold only letters, digits, ".", "-" and "_".

import * as SecureStore from 'expo-secure-store';

export async function getSecret(name: string): Promise<string | null> {
  return SecureStore.getItemAsync(name);
}

export async function setSecret(name: string, value: string): Promise<void> {
  await SecureStore.setItemAsync(name, value);
}

export async function deleteSecret(name: string): Promise<void> {
  await SecureStore.deleteItemAsync(name);
}
