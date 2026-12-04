import { AccountList, isAccountValid, MOST_DELEGATIONS, whyNotHandOver } from '@cq/protocol';
import type { Account } from '@cq/protocol';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorText, t } from '@/i18n/strings';
import { ApiFailure, call } from '@/lib/api';
import { useGoBack } from '@/lib/back';
import { addLogEntry } from '@/lib/log';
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
  const [found, setFound] = useState<Account[]>([]);
  const [chosen, setChosen] = useState<Account | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = session.token;
  const myId = session.account.id;

  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const answer = await call('GET', `/v1/accounts?search=${encodeURIComponent(search.trim())}`, AccountList, { token });
        if (current) {
          // An account whose key bundle does not verify cannot be given a task.
          const valid = answer.accounts.filter(isAccountValid);
          // Each account that was left out is a check that failed, and the log of the device keeps it.
          for (const account of answer.accounts) {
            if (!valid.includes(account)) void addLogEntry(myId, { kind: 'check.account', accountId: account.id });
          }
          setFound(valid);
        }
      } catch (failure) {
        if (current) setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [search, token, myId]);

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
        <TextField label={t('handover.search')} value={search} onChangeText={setSearch} plain />
      </View>

      {found.map((account) => {
        // The rule that would refuse this account is shown on its row, and the row cannot be chosen.
        const refusal = whyNotHandOver(task, session.account.id, [account.id]);
        return (
          <ListRow
            key={account.id}
            title={account.displayName}
            subtitle={`@${account.username}, ${t(`kind.${account.kind}`)}`}
            note={refusal === 'already_participant' ? t('handover.already') : chosen?.id === account.id ? t('handover.chosen') : undefined}
            onPress={refusal ? undefined : () => setChosen(account)}
          />
        );
      })}

      {chosen !== null && (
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
