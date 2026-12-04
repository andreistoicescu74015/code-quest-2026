import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { t } from '@/i18n/strings';
import { formatDateTime } from '@/lib/format';
import { readLog, watchLog } from '@/lib/log';
import type { LogEntry } from '@/lib/log';
import { withSession } from '@/lib/session';
import { displayNameOf, useTasks } from '@/lib/tasks';
import { Spacing, Type, useTheme } from '@/theme';

// The log of the device: what the user of this account did here and every check that failed here.
// An entry is stored with ids only. The title of a task and the name of an account are the ones
// the device reads now, as in the inbox.
export default withSession(function LogScreen({ session }) {
  const theme = useTheme();
  const router = useRouter();
  const { tasks, accounts, state } = useTasks();
  const myId = session.account.id;
  // Null until the stored log has been read.
  const [entries, setEntries] = useState<LogEntry[] | null>(null);

  useEffect(() => {
    let current = true;
    // A read that fails leaves the screen as it was.
    const read = () => void readLog(myId).then((stored) => current && setEntries(stored), () => undefined);
    read();
    // Read again after each entry that is added, so that a check that fails while the screen is open appears on it.
    const stop = watchLog(read);
    return () => {
      current = false;
      stop();
    };
  }, [myId]);

  /** The title of a task as the device reads it now. A task that it cannot read is named by the start of its id. */
  const titleOf = (taskId: string): string =>
    tasks.find((task) => task.taskId === taskId)?.title || `${t('log.unknownTask')} ${taskId.slice(0, 8)}`;

  /** What an entry records, in words. The text of a failed check says that it is one. */
  const describe = (entry: LogEntry): string => {
    switch (entry.kind) {
      case 'task.create':
      case 'task.complete':
        return t(`log.${entry.kind}`, { task: titleOf(entry.taskId) });
      case 'task.handover':
        return t('log.task.handover', { task: titleOf(entry.taskId), name: displayNameOf(entry.accountId, accounts) });
      case 'task.handover.group': {
        // The name of the group is in the roster that the hand-over carries. Without the task, the group is named by the start of its id.
        const target = tasks.find((task) => task.taskId === entry.taskId)?.handovers.find((handover) => handover.target.id === entry.groupId)?.target;
        return t('log.task.handover.group', { task: titleOf(entry.taskId), name: target?.kind === 'group' ? target.roster.roster.name : entry.groupId.slice(0, 8) });
      }
      // A refused roster is named by the start of the id of its group: the name inside it is not one to repeat.
      case 'check.roster':
        return t('log.check.roster', { id: entry.groupId.slice(0, 8), reason: t(`group.fault.${entry.reason}`) });
      case 'refused':
        return t('log.refused', { task: titleOf(entry.taskId), reason: t(`rejection.${entry.reason}`) });
      case 'check.account':
        return t('log.check.account', { id: entry.accountId.slice(0, 8) });
      case 'check.name':
        return t('log.check.name', { shown: entry.accountId.slice(0, 8), known: entry.knownId.slice(0, 8) });
      case 'check.damage':
        return t('log.check.damage', { task: titleOf(entry.taskId), seq: entry.seq, reason: t(`damage.${entry.reason}`) });
      case 'check.rejected':
        return t('log.check.rejected', {
          name: displayNameOf(entry.accountId, accounts),
          task: titleOf(entry.taskId),
          seq: entry.seq,
          reason: t(`rejection.${entry.reason}`),
        });
      default:
        return t(`log.${entry.kind}`);
    }
  };

  // Until the tasks have arrived no entry is drawn: it would name every task as unknown.
  const shown = state === 'loading' ? null : entries;

  return (
    <Screen padded={false}>
      <View style={{ padding: Spacing.four, gap: Spacing.three }}>
        <Banner kind="info" text={t('log.note')} />
        {shown?.length === 0 && <Text style={[Type.small, { color: theme.textSecondary }]}>{t('log.empty')}</Text>}
      </View>
      {/* An entry has no id of its own. Its key is its place counted from the oldest, which stays the same when a newer entry is added. */}
      {shown?.map((entry, index) => {
        // An entry about a task opens it, when the task is on the device.
        const task = 'taskId' in entry ? tasks.find((candidate) => candidate.taskId === entry.taskId) : undefined;
        // A check that failed more than once says how often and when it failed last, below its first-seen time.
        const subtitle =
          entry.times && entry.times > 1
            ? `${formatDateTime(entry.at)}\n${t('log.again', { count: entry.times, time: formatDateTime(entry.lastAt ?? entry.at) })}`
            : formatDateTime(entry.at);
        return (
          <ListRow
            key={shown.length - index}
            title={describe(entry)}
            subtitle={subtitle}
            onPress={task ? () => router.push(`/task/${task.taskId}`) : undefined}
          />
        );
      })}
    </Screen>
  );
});
