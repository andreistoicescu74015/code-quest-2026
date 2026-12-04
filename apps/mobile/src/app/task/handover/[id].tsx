import { MOST_DELEGATIONS, whyNotHandOver } from '@cq/protocol';
import type { Account } from '@cq/protocol';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { GroupTarget } from '@/components/GroupTarget';
import { ListRow } from '@/components/ListRow';
import { NameWarning } from '@/components/NameWarning';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorText, t } from '@/i18n/strings';
import { ApiFailure } from '@/lib/api';
import { useGoBack } from '@/lib/back';
import { canReceive, useAccountSearch } from '@/lib/directory';
import { withSession } from '@/lib/session';
import { useTasks } from '@/lib/tasks';
import { Spacing, Type, useTheme } from '@/theme';

// Handing a task over: pick the account that receives it, see what the rules say, confirm.
export default withSession(function HandOverScreen({ session }) {
  const theme = useTheme();
  const goBack = useGoBack();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tasks, handOver } = useTasks();
  const task = tasks.find((candidate) => candidate.taskId === id);
  const [search, setSearch] = useState('');
  // An account whose key bundle does not verify is not in the answer of the search, so it cannot be given a task.
  const { found, error: searchError } = useAccountSearch(session, search);
  const [chosen, setChosen] = useState<Account | null>(null);
  // Whether the user is choosing a group as the target, in place of an account.
  const [toGroup, setToGroup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!task) {
    return (
      <Screen>
        <Banner kind="warning" text={t('task.notFound')} />
      </Screen>
    );
  }

  const assigning = task.status === 'created';
  const submit = async () => {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      await handOver(task.taskId, chosen);
      goBack();
    } catch (failure) {
      setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
      setBusy(false);
    }
  };

  return (
    <Screen padded={false}>
      <View style={{ padding: Spacing.four, gap: Spacing.three }}>
        <Text style={[Type.subtitle, { color: theme.text }]}>{task.title}</Text>
        <Banner
          kind="info"
          text={assigning ? t('handover.info.assign') : t('handover.info.delegate', { used: task.delegationsUsed, most: MOST_DELEGATIONS })}
        />
        {error !== null && <Banner kind="error" text={error} />}
        {searchError !== null && <Banner kind="error" text={searchError} />}
        {/* The target is an account or a group. The part for a group is a component of its own. */}
        <View style={{ flexDirection: 'row', gap: Spacing.two }}>
          <View style={{ flex: 1 }}>
            <Button label={t('handover.target.account')} onPress={() => setToGroup(false)} kind={toGroup ? 'text' : 'tonal'} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={t('handover.target.group')} onPress={() => setToGroup(true)} kind={toGroup ? 'tonal' : 'text'} />
          </View>
        </View>
        {!toGroup && <TextField label={t('handover.search')} value={search} onChangeText={setSearch} plain />}
      </View>

      {toGroup && <GroupTarget session={session} task={task} onDone={goBack} />}

      {!toGroup && found?.map((entry) => {
        const { account } = entry;
        // The rule that would refuse this account is shown on its row, and the row cannot be chosen.
        const refusal = whyNotHandOver(task, session.account.id, [account.id]);
        // Nor can a closed account be chosen, or one that the server shows under a user name this device knows for another account.
        const note = entry.nameChanged
          ? t('directory.nameChanged')
          : entry.closed
            ? t('directory.closed')
            : refusal === 'already_participant'
              ? t('handover.already')
              : chosen?.id === account.id
                ? t('handover.chosen')
                : undefined;
        return (
          <View key={account.id}>
            <ListRow
              title={account.displayName}
              subtitle={`@${account.username}, ${t(`kind.${account.kind}`)}`}
              note={note}
              onPress={refusal || !canReceive(entry) ? undefined : () => setChosen(account)}
            />
            {entry.nameChanged && (
              <View style={{ padding: Spacing.four }}>
                <NameWarning myId={session.account.id} account={account} />
              </View>
            )}
          </View>
        );
      })}

      {!toGroup && chosen !== null && (
        <View style={{ padding: Spacing.four, gap: Spacing.three }}>
          <Text style={[Type.body, { color: theme.text }]}>{t('handover.confirm', { name: chosen.displayName })}</Text>
          <Button
            label={t(assigning ? 'handover.submit.assign' : 'handover.submit.delegate', { name: chosen.displayName })}
            onPress={submit}
            loading={busy}
          />
        </View>
      )}
    </Screen>
  );
});
