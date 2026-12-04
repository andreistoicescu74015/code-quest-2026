import { Account, isAccountValid } from '@cq/protocol';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Fingerprint } from '@/components/Fingerprint';
import { Screen } from '@/components/Screen';
import { errorText, t } from '@/i18n/strings';
import { ApiFailure, call } from '@/lib/api';
import { withSession } from '@/lib/session';
import { Spacing, Type, useTheme } from '@/theme';

export default withSession(function PersonScreen({ session }) {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token } = session;
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    call('GET', `/v1/accounts/${id}`, Account, { token }).then(
      (answer) => {
        if (!current) return;
        // The answer has to be the account that was asked for, with keys that verify against its id.
        if (answer.id === id && isAccountValid(answer)) setAccount(answer);
        else setError(t('person.invalid'));
      },
      (failure) => current && setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown')),
    );
    return () => {
      current = false;
    };
  }, [id, token]);

  return (
    <Screen>
      {error !== null && <Banner kind="error" text={error} />}
      {account !== null && (
        <>
          <View style={{ gap: Spacing.one }}>
            <Text style={[Type.title, { color: theme.text }]}>{account.displayName}</Text>
            <Text style={[Type.small, { color: theme.textSecondary }]}>
              @{account.username}, {t(`kind.${account.kind}`)}
            </Text>
          </View>
          <Fingerprint accountId={account.id} />
        </>
      )}
    </Screen>
  );
});
