// The open session in the browser: in the storage of the tab, so that each tab can hold a different account.

const NAME = 'cq.session';

export async function readSession(): Promise<string | null> {
  return window.sessionStorage.getItem(NAME);
}

export async function writeSession(value: string | null): Promise<void> {
  if (value === null) window.sessionStorage.removeItem(NAME);
  else window.sessionStorage.setItem(NAME, value);
}
