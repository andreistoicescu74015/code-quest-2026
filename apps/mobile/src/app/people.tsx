import { AccountList, isAccountValid } from '@cq/protocol';
import type { Account } from '@cq/protocol';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorText, t } from '@/i18n/strings';
import { ApiFailure, call } from '@/lib/api';
import { addLogEntry } from '@/lib/log';
import { withSession } from '@/lib/session';
import { Spacing, Type, useTheme } from '@/theme';

type Found = { accounts: Account[]; rejected: number };

export default withSession(function PeopleScreen({ session }) {
  const theme = useTheme();
  const router = useRouter();
  const { account: me, token } = session;
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    // Waits for a pause in typing before it asks the server.
    const timer = setTimeout(async () => {
      try {
        const answer = await call('GET', `/v1/accounts?search=${encodeURIComponent(search.trim())}`, AccountList, { token });
        // The server is not trusted for the keys it hands out: an account whose key bundle does not verify is left out.
        const accounts = answer.accounts.filter(isAccountValid);
        if (current) {
          // Each account that was left out is a check that failed, and the log of the device keeps it.
          for (const account of answer.accounts) {
            if (!accounts.includes(account)) void addLogEntry(me.id, { kind: 'check.account', accountId: account.id });
          }
          setFound({ accounts, rejected: answer.accounts.length - accounts.length });
          setError(null);
        }
      } catch (failure) {
        if (current) setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
      }
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [search, token, me.id]);

  return (
    <Screen padded={false}>
      <View style={{ padding: Spacing.four, gap: Spacing.three }}>
        <TextField label={t('people.search')} value={search} onChangeText={setSearch} plain />
        {error !== null && <Banner kind="error" text={error} />}
        {found !== null && found.rejected > 0 && <Banner kind="warning" text={t('people.rejected', { count: found.rejected })} />}
        {found !== null && found.accounts.length === 0 && <Text style={[Type.small, { color: theme.textSecondary }]}>{t('people.empty')}</Text>}
      </View>
      {found?.accounts.map((account) => (
        <ListRow
          key={account.id}
          title={account.id === me.id ? `${account.displayName} (${t('people.you')})` : account.displayName}
          subtitle={`@${account.username}`}
          note={t(`kind.${account.kind}`)}
          onPress={() => router.push(`/person/${account.id}`)}
        />
      ))}
    </Screen>
  );
});
