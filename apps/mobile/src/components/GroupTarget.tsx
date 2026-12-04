import { membersOf, recipientsInGroup, whyNotHandOver } from '@cq/protocol';
import type { TaskView } from '@cq/protocol';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/ListRow';
import { errorText, t } from '@/i18n/strings';
import { ApiFailure } from '@/lib/api';
import { refusalText, useGroups } from '@/lib/groups';
import type { OpenSession } from '@/lib/session';
import { useTasks } from '@/lib/tasks';
import { Spacing, Type, useTheme } from '@/theme';

type Props = { session: OpenSession; task: TaskView; onDone: () => void };

/**
 * The part of the hand-over screen that gives a task to a group: the groups to choose from, then who will
 * receive the task and who is left out because they take part already, then the confirmation.
 * A group whose roster this device refuses is listed and cannot be chosen.
 */
export function GroupTarget({ session, task, onDone }: Props) {
  const theme = useTheme();
  const { handOverToGroup } = useTasks();
  const { groups, error: readError, reload } = useGroups(session);
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const myId = session.account.id;

  if (!groups) return readError === null ? null : <View style={{ padding: Spacing.four }}><Banner kind="error" text={readError} /></View>;

  const nameOf = (accountId: string): string => groups.accounts[accountId]?.displayName ?? accountId.slice(0, 8);
  const names = (ids: string[]): string => ids.map(nameOf).join(', ');
  const group = groups.groups.find((candidate) => candidate.signed.roster.groupId === chosen && !candidate.fault);
  const roster = group?.signed.roster;
  // The members who do not take part yet receive the task. The rule of the task is asked for exactly them.
  const receive = roster ? recipientsInGroup(task, roster) : [];
  const leftOut = roster ? membersOf(roster).filter((member) => !receive.includes(member)) : [];
  const refusal = whyNotHandOver(task, myId, receive);
  // The server refuses a wrapped key for a closed account, so such a hand-over is not offered.
  const closed = receive.filter((member) => groups.accounts[member]?.closed);

  const submit = async () => {
    if (!roster) return;
    setBusy(true);
    setError(null);
    try {
      await handOverToGroup(task.taskId, roster.groupId, roster.version);
      onDone();
    } catch (failure) {
      setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
      // The groups are read again, so that the screen shows the roster that a new attempt would use.
      await reload();
      setBusy(false);
    }
  };

  return (
    <>
      <View style={{ paddingHorizontal: Spacing.four, gap: Spacing.three }}>
        {error !== null && <Banner kind="error" text={error} />}
        {groups.groups.filter((candidate) => candidate.fault).map((candidate) => <Banner key={candidate.signed.roster.groupId} kind="error" text={refusalText(candidate, groups)} />)}
        {groups.groups.length === 0 && <Text style={[Type.small, { color: theme.textSecondary }]}>{t('groups.empty')}</Text>}
      </View>
      {groups.groups.map((candidate) => {
        const one = candidate.signed.roster;
        return (
          <ListRow
            key={one.groupId}
            title={one.name}
            subtitle={candidate.fault ? undefined : t('groups.row', { leader: nameOf(one.leader), count: one.members.length })}
            note={candidate.fault ? t('handover.group.refused') : chosen === one.groupId ? t('handover.chosen') : undefined}
            onPress={candidate.fault ? undefined : () => setChosen(one.groupId)}
          />
        );
      })}

      {roster && (
        <View style={{ padding: Spacing.four, gap: Spacing.three }}>
          {receive.length > 0 && <Text style={[Type.body, { color: theme.text }]}>{t('handover.group.receive', { names: names(receive) })}</Text>}
          {leftOut.length > 0 && <Text style={[Type.body, { color: theme.textSecondary }]}>{t('handover.group.leftOut', { names: names(leftOut) })}</Text>}
          {refusal !== null ? (
            <Banner kind="error" text={refusal === 'no_recipients' ? t('handover.group.nobody') : t('error.rule', { reason: t(`rejection.${refusal}`) })} />
          ) : closed.length > 0 ? (
            <Banner kind="error" text={t('handover.group.closed', { names: names(closed) })} />
          ) : (
            <>
              <Text style={[Type.small, { color: theme.textSecondary }]}>{t('handover.group.confirm', { version: roster.version })}</Text>
              <Button
                label={t(task.status === 'created' ? 'handover.group.submit.assign' : 'handover.group.submit.delegate', { name: roster.name })}
                onPress={submit}
                loading={busy}
              />
            </>
          )}
        </View>
      )}
    </>
  );
}
