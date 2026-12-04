// System notifications on the phone, through expo-notifications. They are local: the application
// raises them itself while it is open, because Expo Go cannot receive a push notification.
// Every call into the module is wrapped, because an unhandled rejection stops Expo Go with a red screen.
//
// Do not call a push-token function here (getExpoPushTokenAsync, getDevicePushTokenAsync,
// addPushTokenListener): they throw in Expo Go on Android.

import * as Notifications from 'expo-notifications';

import { t } from '@/i18n/strings';

export type NoticePermission = 'granted' | 'denied' | 'ask';

const CHANNEL = 'tasks';
let channelExists = false;

try {
  // Decides what Android does with a notification raised while the application is on the screen,
  // which is when all of ours are raised. With shouldPlaySound false it shows no heads-up banner.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
} catch {
  // The inbox and the banner inside the application do not depend on system notifications.
}

function named(status: Notifications.NotificationPermissionsStatus): NoticePermission {
  if (status.granted) return 'granted';
  return status.canAskAgain ? 'ask' : 'denied';
}

/** Makes the channel that the notifications go to, then asks the user for the permission. */
export async function prepareNotices(): Promise<void> {
  try {
    // HIGH is the importance that lets a notification come down over the screen.
    const channel = await Notifications.setNotificationChannelAsync(CHANNEL, { name: t('inbox.title'), importance: Notifications.AndroidImportance.HIGH });
    channelExists = channel !== null;
  } catch {
    // Channel calls can throw in Expo Go (expo/expo#53907). A notification then goes to the default channel.
  }
  await askNoticePermission();
}

export async function noticePermission(): Promise<NoticePermission> {
  try {
    return named(await Notifications.getPermissionsAsync());
  } catch {
    return 'denied';
  }
}

export async function askNoticePermission(): Promise<NoticePermission> {
  try {
    return named(await Notifications.requestPermissionsAsync());
  } catch {
    return 'denied';
  }
}

/** Shows a system notification now. Does nothing when the user has not allowed it. Never rejects. */
export async function showNotice(title: string, body: string): Promise<void> {
  if ((await noticePermission()) !== 'granted') return;
  try {
    // The channel, or an explicit null: both mean "now". The module refuses a trigger that is undefined.
    await Notifications.scheduleNotificationAsync({ content: { title, body }, trigger: channelExists ? { channelId: CHANNEL } : null });
  } catch {
    // The notice stays in the inbox.
  }
}
