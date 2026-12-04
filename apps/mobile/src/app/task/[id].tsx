import { fromB64u, toHex } from '@cq/protocol';
import type { HistoryItem } from '@cq/protocol';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Screen } from '@/components/Screen';
import { nameOf, TaskCard } from '@/components/TaskCard';
import { t } from '@/i18n/strings';
import { formatDateTime } from '@/lib/format';
import { withSession } from '@/lib/session';
import { useTasks } from '@/lib/tasks';
import { Radius, Spacing, Type, useTheme } from '@/theme';

export default withSession(function TaskScreen({ session }) {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tasks, accounts } = useTasks();
  const task = tasks.find((candidate) => candidate.taskId === id);
  const myId = session.account.id;

  if (!task) {
    return (
      <Screen>
        <Banner kind="warning" text={t('task.notFound')} />
      </Screen>
    );
  }

  /** What an event did, in words. */
  const describe = (item: HistoryItem): string => t('task.history.create', { name: nameOf(item.author, accounts, myId) });

  return (
    <Screen>
      {task.damage !== null && (
        <Banner
          kind="error"
          text={t(task.creator === '' ? 'task.damaged.whole' : 'task.damaged.from', {
            seq: task.damage.seq,
            reason: t(`damage.${task.damage.reason}`),
          })}
        />
      )}

      <TaskCard task={task} accounts={accounts} myId={myId} />

      {task.creator !== '' && (
        <View style={styles.section}>
          <Text style={[Type.label, { color: theme.textSecondary }]}>{t('task.description')}</Text>
          <Text selectable style={[Type.body, { color: theme.text }]}>
            {task.description === '' ? t('task.noDescription') : task.description}
          </Text>
        </View>
      )}

      {task.history.length > 0 && (
        <View style={styles.section}>
          <Text style={[Type.label, { color: theme.textSecondary }]}>{t('task.history')}</Text>
          {task.history.map((item) => (
            <View key={item.seq} style={[styles.event, { backgroundColor: theme.surface, borderColor: theme.outlineVariant }]}>
              <Text style={[Type.body, { color: theme.text }]}>{describe(item)}</Text>
              <Text style={[Type.small, { color: theme.textSecondary }]}>
                {formatDateTime(item.createdAt)}, {t('task.history.verified')}
              </Text>
              {item.rejected !== null && (
                <Text style={[Type.small, { color: theme.error }]}>{t('task.history.rejected', { reason: t(`rejection.${item.rejected}`) })}</Text>
              )}
            </View>
          ))}
        </View>
      )}

      {task.head !== null && (
        <Text selectable style={[Type.mono, { color: theme.textSecondary }]}>
          {t('task.head', { seq: task.head.seq, hash: toHex(fromB64u(task.head.hash)).slice(0, 8) })}
        </Text>
      )}
    </Screen>
  );
});

const styles = StyleSheet.create({
  section: { gap: Spacing.two },
  event: { borderWidth: 1, borderRadius: Radius.control, padding: Spacing.three, gap: Spacing.half },
});
