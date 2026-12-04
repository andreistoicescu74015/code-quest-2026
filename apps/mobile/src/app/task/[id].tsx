import { fromB64u, MOST_DELEGATIONS, NOTE_LENGTH, toHex } from '@cq/protocol';
import type { HistoryItem } from '@cq/protocol';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Chain } from '@/components/Chain';
import { Screen } from '@/components/Screen';
import { nameOf, TaskCard } from '@/components/TaskCard';
import { TextField } from '@/components/TextField';
import { errorText, t } from '@/i18n/strings';
import { ApiFailure } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { withSession } from '@/lib/session';
import { useTasks } from '@/lib/tasks';
import { Radius, Spacing, Type, useTheme } from '@/theme';

export default withSession(function TaskScreen({ session }) {
  const theme = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tasks, accounts, complete } = useTasks();
  // Completing asks for a confirmation on this screen: the note, then a second press.
  const [completing, setCompleting] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    if (item.body.type === 'complete') return t('task.history.complete', { name: name(item.author) });
    const handover = task.handovers.find((candidate) => candidate.seq === item.seq);
    const key = handover?.kind === 'assignment' ? 'task.history.assign' : 'task.history.delegate';
    const { target } = item.body;
    return t(key, { name: name(item.author), target: target.kind === 'group' ? t('chain.group', { name: target.roster.roster.name }) : name(target.id) });
  };

  // The two actions of the screen, handing the task over and completing it, are for a participant
  // of a task that is not completed and whose history verifies.
  const canWrite = task.damage === null && task.completion === null && task.participants.includes(myId);
  const limitReached = canWrite && task.status !== 'created' && task.delegationsUsed >= MOST_DELEGATIONS;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await complete(task.taskId, note);
      setCompleting(false);
    } catch (failure) {
      setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
    }
    setBusy(false);
  };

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

      {/* A task that cannot be read has no chain to draw. */}
      {task.creator !== '' && <Chain task={task} accounts={accounts} name={name} />}

      <TaskCard task={task} accounts={accounts} myId={myId} />

      {/* Outside the form below: when somebody else completes the task first, the form goes away and this text says why. */}
      {/* Not when the task shows this account's own completion: the answer was lost on the way, and the completion went through. */}
      {error !== null && task.completion?.by !== myId && <Banner kind="error" text={error} />}

      {canWrite && !completing && !limitReached && (
        <Button label={t(task.status === 'created' ? 'task.assign' : 'task.delegate')} onPress={() => router.push(`/task/handover/${task.taskId}`)} />
      )}
      {canWrite && !completing && <Button label={t('task.complete')} onPress={() => setCompleting(true)} kind="tonal" />}
      {canWrite && completing && (
        <View style={styles.section}>
          <Text style={[Type.body, { color: theme.text }]}>{t('task.complete.info')}</Text>
          <TextField label={t('task.complete.note')} value={note} onChangeText={(text) => setNote(text.slice(0, NOTE_LENGTH))} multiline />
          <Button label={t('task.complete.confirm')} onPress={submit} loading={busy} />
          <Button
            label={t('task.complete.cancel')}
            onPress={() => {
              setCompleting(false);
              setError(null);
            }}
            kind="text"
            disabled={busy}
          />
        </View>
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

      {task.completion !== null && (
        <View style={styles.section}>
          <Text style={[Type.label, { color: theme.textSecondary }]}>{t('task.completion')}</Text>
          <Text style={[Type.small, { color: theme.textSecondary }]}>
            {t('task.completedBy', { name: name(task.completion.by), time: formatDateTime(task.completion.at) })}
          </Text>
          <Text selectable style={[Type.body, { color: theme.text }]}>
            {task.completion.note === '' ? t('task.completion.noNote') : task.completion.note}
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
