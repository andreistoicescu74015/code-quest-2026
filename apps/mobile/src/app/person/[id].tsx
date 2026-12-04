import { Account, isAccountValid } from '@cq/protocol';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Fingerprint } from '@/components/Fingerprint';
import { NameWarning } from '@/components/NameWarning';
import { Screen } from '@/components/Screen';
import { errorText, t } from '@/i18n/strings';
import { ApiFailure, call } from '@/lib/api';
import { learnNames } from '@/lib/directory';
import { addLogEntry } from '@/lib/log';
import { formatDateTime } from '@/lib/format';
import { withSession } from '@/lib/session';
import { Spacing, Type, useTheme } from '@/theme';

export default withSession(function PersonScreen({ session }) {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token } = session;
  const myId = session.account.id;
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    call('GET', `/v1/accounts/${id}`, Account, { token }).then(
      async (answer) => {
        if (!current) return;
        // The answer has to be the account that was asked for, with keys that verify against its id.
        if (answer.id !== id || !isAccountValid(answer)) {
          setError(t('person.invalid'));
          return;
        }
        setAccount(answer);
        // The device learns the user name of every verified account it meets, and records it when the name
        // now points to another account than the one this device first saw under it.
        const names = await learnNames(myId, [answer]);
        const knownId = names.get(answer.username);
        if (knownId !== undefined && knownId !== answer.id) void addLogEntry(myId, { kind: 'check.name', accountId: answer.id, knownId });
      },
      (failure) => current && setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown')),
    );
    return () => {
      current = false;
    };
  }, [id, token, myId]);

  return (
    <Screen>
      {error !== null && <Banner kind="error" text={error} />}
      {account !== null && (
        <>
          <NameWarning myId={myId} account={account} />
          <View style={{ gap: Spacing.one }}>
            <Text style={[Type.title, { color: theme.text }]}>{account.displayName}</Text>
            <Text style={[Type.small, { color: theme.textSecondary }]}>
              @{account.username}, {t(`kind.${account.kind}`)}
            </Text>
          </View>
          {account.closed !== undefined && <Banner kind="warning" text={t('directory.closedSince', { time: formatDateTime(account.closed.at) })} />}
          <Fingerprint accountId={account.id} />
        </>
      )}
    </Screen>
  );
});
