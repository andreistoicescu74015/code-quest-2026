import type { Account, TaskView } from '@cq/protocol';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { chainWords, holderNames } from '@/components/Chain';
import { ChainStrip } from '@/components/ChainStrip';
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

/**
 * A task as a card: what it is, when it is due, where it stands, who has it and who completed it.
 * The card of the list, the one that opens the task, also shows the chain of the task as a strip.
 */
export function TaskCard({ task, accounts, myId, onPress }: Props) {
  const theme = useTheme();
  const unreadable = task.creator === '';
  // A completed task has no deadline left to miss.
  const overdue = !unreadable && task.completion === null && task.deadline < Date.now();
  const deadline = t('task.deadline', { time: formatDateTime(task.deadline) });
  const status = t(`status.${task.status}`);

  const content = (
    <>
      {/* On the task screen the card has no strip, because the tree of the chain stands right above it. */}
      {onPress && !unreadable && (
        <View style={styles.strip}>
          <ChainStrip task={task} accounts={accounts} />
        </View>
      )}
      <Text style={[Type.subtitle, { color: theme.text }]}>{unreadable ? task.taskId.slice(0, 8) : task.title}</Text>
      {!unreadable && <Text style={[Type.small, { color: overdue ? theme.warning : theme.textSecondary }]}>{deadline}</Text>}
      <View style={styles.labels}>
        {!unreadable && (
          <StatusLabel
            text={status}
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
            {t('task.heldBy', { names: holderNames(task, (holder) => nameOf(holder, accounts, myId)) })}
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

  // The card of the list is one button, so a screen reader is given its texts in one piece, with the chain in words in place of the strip.
  const said = unreadable
    ? undefined
    : [task.title, deadline, status, overdue && t('status.overdue'), task.damage && t('status.damaged'), chainWords(task, (accountId) => nameOf(accountId, accounts, myId))]
        .filter(Boolean)
        .join('. ');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={said} android_ripple={{ color: theme.outlineVariant }} onPress={onPress} style={style}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: Radius.card, padding: Spacing.four, gap: Spacing.two },
  // The strip stands a little further from the title than the texts of the card stand from each other.
  strip: { marginBottom: Spacing.one },
  labels: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
