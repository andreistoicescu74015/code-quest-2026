import { MOST_DELEGATIONS } from '@cq/protocol';
import type { Account, TaskView } from '@cq/protocol';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { StatusLabel } from '@/components/StatusLabel';
import { t } from '@/i18n/strings';
import { formatDateTime } from '@/lib/format';
import { Radius, Spacing, Type, useTheme } from '@/theme';

type Props = {
  task: TaskView;
  accounts: Record<string, Account>;
  myId: string;
  onPress?: () => void;
};

/** The name of an account as a card shows it, with "(you)" for the account of this device. */
export function nameOf(accountId: string, accounts: Record<string, Account>, myId: string): string {
  const name = accounts[accountId]?.displayName ?? accountId.slice(0, 8);
  return accountId === myId ? `${name} (${t('task.you')})` : name;
}

/** A task as a card: what it is, when it is due, where it stands, who has it, who made it and who completed it. */
export function TaskCard({ task, accounts, myId, onPress }: Props) {
  const theme = useTheme();
  const unreadable = task.creator === '';
  // A completed task has no deadline left to miss.
  const overdue = !unreadable && task.completion === null && task.deadline < Date.now();

  const content = (
    <>
      <Text style={[Type.subtitle, { color: theme.text }]}>{unreadable ? task.taskId.slice(0, 8) : task.title}</Text>
      {!unreadable && (
        <Text style={[Type.small, { color: overdue ? theme.warning : theme.textSecondary }]}>
          {t('task.deadline', { time: formatDateTime(task.deadline) })}
        </Text>
      )}
      <View style={styles.labels}>
        {!unreadable && (
          <StatusLabel
            text={t(`status.${task.status}`)}
            tone={task.status === 'created' ? 'neutral' : task.status === 'completed' ? 'success' : 'info'}
            filled={task.status === 'completed'}
          />
        )}
        {overdue && <StatusLabel text={t('status.overdue')} tone="warning" />}
        {task.damage && <StatusLabel text={t('status.damaged')} tone="error" filled />}
      </View>
      {!unreadable && (
        <>
          <Text style={[Type.small, { color: theme.text }]}>
            {t('task.heldBy', { names: task.holders.map((holder) => nameOf(holder, accounts, myId)).join(', ') })}
          </Text>
          <Text style={[Type.small, { color: theme.textSecondary }]}>
            {t('task.delegations', { used: task.delegationsUsed, most: MOST_DELEGATIONS })}
          </Text>
          <Text style={[Type.small, { color: theme.textSecondary }]}>
            {t('task.createdBy', { name: nameOf(task.creator, accounts, myId), time: formatDateTime(task.createdAt) })}
          </Text>
          {task.completion !== null && (
            <Text style={[Type.small, { color: theme.textSecondary }]}>
              {t('task.completedBy', { name: nameOf(task.completion.by, accounts, myId), time: formatDateTime(task.completion.at) })}
            </Text>
          )}
        </>
      )}
    </>
  );

  const style = [styles.card, { backgroundColor: theme.surface, borderColor: task.damage ? theme.error : theme.outlineVariant }];
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Pressable accessibilityRole="button" android_ripple={{ color: theme.outlineVariant }} onPress={onPress} style={style}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: Radius.card, padding: Spacing.four, gap: Spacing.two },
  labels: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
