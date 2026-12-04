import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { t } from '@/i18n/strings';
import { formatDateTime } from '@/lib/format';
import { withSession } from '@/lib/session';
import { displayNameOf, useTasks } from '@/lib/tasks';
import { askNoticePermission, noticePermission, showNotice } from '@/platform/notify';
import type { NoticePermission } from '@/platform/notify';
import { Spacing, Type, useTheme } from '@/theme';

// The inbox: every task the account received and every completion of a task it takes part in.
// It is stored on the device and filled by every synchronization, so what happened while the
// application was closed is here after the next start.
export default withSession(function InboxScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { tasks, accounts, state, inbox, unread, markRead, markAllRead } = useTasks();
  // Null until the device has said whether it may show notifications.
  const [permission, setPermission] = useState<NoticePermission | null>(null);

  useEffect(() => {
    let current = true;
    noticePermission().then((answer) => current && setPermission(answer));
    return () => {
      current = false;
    };
  }, []);

  return (
    <Screen padded={false}>
      <View style={{ padding: Spacing.four, gap: Spacing.three }}>
        {unread > 0 && <Button label={t('inbox.markAll')} onPress={markAllRead} kind="tonal" />}
        {/* The question is asked from a press, because a browser accepts it in no other way. */}
        {permission === 'ask' && <Button label={t('inbox.notify.enable')} onPress={async () => setPermission(await askNoticePermission())} />}
        {permission === 'denied' && <Banner kind="info" text={t('inbox.notify.denied')} />}
        <Button label={t('inbox.notify.test')} onPress={() => void showNotice(t('notice.test.title'), t('notice.test.body'))} kind="text" />
        {inbox.length === 0 && <Text style={[Type.small, { color: theme.textSecondary }]}>{t('inbox.empty')}</Text>}
      </View>
      {/* A notice is stored without the title of its task. The title comes from the task as it is decrypted now. */}
      {inbox.map((notice) => {
        const task = tasks.find((candidate) => candidate.taskId === notice.taskId);
        // A task that is listed but cannot be read has no title. Until the tasks have arrived, nothing is said about the task at all.
        const title = task ? task.title || t('status.damaged') : state === 'ready' ? t('inbox.unknownTask') : null;
        const time = formatDateTime(notice.at);
        return (
          <ListRow
            key={notice.id}
            title={t(`inbox.${notice.kind}`, { name: displayNameOf(notice.by, accounts) })}
            subtitle={title === null ? time : t('inbox.subtitle', { title, time })}
            note={notice.read ? undefined : t('inbox.new')}
            onPress={() => {
              markRead(notice.id);
              router.push(`/task/${notice.taskId}`);
            }}
          />
        );
      })}
    </Screen>
  );
});
