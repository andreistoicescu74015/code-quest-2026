// System notifications in the browser, through its Notification interface.
// Nothing here runs when the module loads, and every use first checks that the interface is there.

export type NoticePermission = 'granted' | 'denied' | 'ask';

const supported = (): boolean => typeof window !== 'undefined' && 'Notification' in window;

/** The browser calls the state before any answer "default". */
const named = (permission: NotificationPermission): NoticePermission => (permission === 'default' ? 'ask' : permission);

/** Nothing to prepare: a browser accepts the permission question only from a press, so the inbox screen asks it. */
export async function prepareNotices(): Promise<void> {}

export async function noticePermission(): Promise<NoticePermission> {
  return supported() ? named(window.Notification.permission) : 'denied';
}

export async function askNoticePermission(): Promise<NoticePermission> {
  return supported() ? named(await window.Notification.requestPermission()) : 'denied';
}

/** Shows a system notification now. Does nothing when the user has not allowed it. Never rejects. */
export async function showNotice(title: string, body: string): Promise<void> {
  if (!supported() || window.Notification.permission !== 'granted') return;
  try {
    new window.Notification(title, { body });
  } catch {
    // Some browsers build a notification only from a service worker. The notice stays in the inbox.
  }
}
