// Secrets in the browser: the storage of the browser profile.
// Any script on the page can read it. The browser client exists to show several users
// on one laptop, and the phone, with keystore.native.ts, is the reference.

export async function getSecret(name: string): Promise<string | null> {
  return window.localStorage.getItem(name);
}

export async function setSecret(name: string, value: string): Promise<void> {
  window.localStorage.setItem(name, value);
}

export async function deleteSecret(name: string): Promise<void> {
  window.localStorage.removeItem(name);
}
