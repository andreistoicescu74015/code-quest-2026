import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Fingerprint } from '@/components/Fingerprint';
import { Screen } from '@/components/Screen';
import { t } from '@/i18n/strings';
import { useSession, withSession } from '@/lib/session';
import { Spacing, Type, useTheme } from '@/theme';

export default withSession(function ProfileScreen({ session }) {
  const theme = useTheme();
  const router = useRouter();
  const { logout } = useSession();
  const [busy, setBusy] = useState(false);
  const { account } = session;

  return (
    <Screen>
      <View style={{ gap: Spacing.one }}>
        <Text style={[Type.title, { color: theme.text }]}>{account.displayName}</Text>
        <Text style={[Type.small, { color: theme.textSecondary }]}>
          @{account.username}, {t(`kind.${account.kind}`)}
        </Text>
      </View>
      <Fingerprint accountId={account.id} />
      <Banner kind="info" text={t('profile.keysNote')} />
      <Button label={t('profile.log')} onPress={() => router.push('/log')} kind="tonal" />
      <Button
        label={t('profile.logout')}
        kind="tonal"
        loading={busy}
        onPress={() => {
          setBusy(true);
          void logout();
        }}
      />
      <Button label={t('login.selfTest')} onPress={() => router.push('/selftest')} kind="text" />
    </Screen>
  );
});
