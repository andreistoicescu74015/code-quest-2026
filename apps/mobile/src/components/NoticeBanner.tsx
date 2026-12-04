import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/i18n/strings';
import { displayNameOf, useTasks } from '@/lib/tasks';
import { Radius, Spacing, TOUCH_TARGET, Type, useTheme } from '@/theme';

/** How long the banner stays when nobody presses it. The notice itself stays in the inbox. */
const SHOWN_MS = 8_000;

/** The newest notice, at the bottom of whatever screen is open. Pressing it opens the task. */
export function NoticeBanner() {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { banner, tasks, accounts, markRead, dismissBanner } = useTasks();
  const shown = banner?.id;

  useEffect(() => {
    if (shown === undefined) return;
    const timer = setTimeout(dismissBanner, SHOWN_MS);
    return () => clearTimeout(timer);
    // A newer notice takes the place of the one shown, and the wait starts again.
  }, [shown]);

  if (!banner) return null;

  return (
    <Pressable
      accessibilityRole="alert"
      accessibilityHint={t('banner.hint')}
      android_ripple={{ color: theme.onPrimary }}
      onPress={() => {
        markRead(banner.id);
        dismissBanner();
        // Not a push: when this task is the screen that is open, a push would put a second copy on top, and the arrow would lead from one copy to the other.
        router.navigate(`/task/${banner.taskId}`);
      }}
      style={[styles.banner, { bottom: insets.bottom + Spacing.four, backgroundColor: theme.primary }]}>
      {/* The title may appear here, unlike in the system notification: this text is seen only inside the application. */}
      <Text numberOfLines={3} style={[Type.label, { color: theme.onPrimary }]}>
        {t(`banner.${banner.kind}`, {
          name: displayNameOf(banner.by, accounts),
          title: tasks.find((task) => task.taskId === banner.taskId)?.title || t('inbox.unknownTask'),
        })}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: Spacing.four,
    right: Spacing.four,
    minHeight: TOUCH_TARGET,
    borderRadius: Radius.control,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    justifyContent: 'center',
  },
});
