import { fromB64u, MOST_DELEGATIONS, toHex } from '@cq/protocol';
import type { HistoryItem } from '@cq/protocol';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { nameOf, TaskCard } from '@/components/TaskCard';
import { t } from '@/i18n/strings';
import { formatDateTime } from '@/lib/format';
import { withSession } from '@/lib/session';
import { useTasks } from '@/lib/tasks';
import { Radius, Spacing, Type, useTheme } from '@/theme';

export default withSession(function TaskScreen({ session }) {
  const theme = useTheme();
  const router = useRouter();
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

  const name = (accountId: string): string => nameOf(accountId, accounts, myId);

  /** What an event did, in words. */
  const describe = (item: HistoryItem): string => {
    if (item.body.type === 'create') return t('task.history.create', { name: name(item.author) });
    const handover = task.handovers.find((candidate) => candidate.seq === item.seq);
    const key = handover?.kind === 'assignment' ? 'task.history.assign' : 'task.history.delegate';
    return t(key, { name: name(item.author), target: name(item.body.target.id) });
  };

  // The one action of the screen: handing the task over, while the rules still allow it.
  const canWrite = task.damage === null && task.participants.includes(myId);
  const limitReached = canWrite && task.status !== 'created' && task.delegationsUsed >= MOST_DELEGATIONS;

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

      {canWrite && !limitReached && (
        <Button label={t(task.status === 'created' ? 'task.assign' : 'task.delegate')} onPress={() => router.push(`/task/handover/${task.taskId}`)} />
      )}
      {limitReached && <Banner kind="info" text={t('task.limitReached', { most: MOST_DELEGATIONS })} />}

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
            <View
              key={item.seq}
              style={[styles.event, { backgroundColor: theme.surface, borderColor: item.rejected ? theme.error : theme.outlineVariant }]}>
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
