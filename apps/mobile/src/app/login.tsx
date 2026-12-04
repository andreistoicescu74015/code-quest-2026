import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorText, t } from '@/i18n/strings';
import { ApiFailure } from '@/lib/api';
import { deviceAccounts } from '@/lib/device';
import type { DeviceAccount } from '@/lib/device';
import { useSession } from '@/lib/session';
import { Spacing, Type, useTheme } from '@/theme';

export default function LoginScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { login, ended } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [onThisDevice, setOnThisDevice] = useState<DeviceAccount[] | null>(null);

  // Read again each time the screen comes back in front: the self-test screen, opened from here, can remove the accounts of the device.
  useFocusEffect(
    useCallback(() => {
      deviceAccounts().then(setOnThisDevice, () => setOnThisDevice([]));
    }, []),
  );

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await login(username.trim().toLowerCase(), password);
    } catch (failure) {
      setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
      setBusy(false);
    }
  };

  return (
    <Screen>
      {ended === 'expired' && error === null && <Banner kind="info" text={t('login.ended')} />}
      {error !== null && <Banner kind="error" text={error} />}
      <TextField label={t('login.username')} value={username} onChangeText={setUsername} plain />
      <TextField label={t('login.password')} value={password} onChangeText={setPassword} secret onSubmit={submit} />
      <Button label={t('login.submit')} onPress={submit} loading={busy} disabled={username.trim() === '' || password === ''} />
      <Button label={t('login.toRegister')} onPress={() => router.push('/register')} kind="text" />

      {onThisDevice !== null && (
        <View style={{ gap: Spacing.two }}>
          <Text style={[Type.label, { color: theme.textSecondary }]}>{t('login.onThisDevice')}</Text>
          {onThisDevice.length === 0 && <Text style={[Type.small, { color: theme.textSecondary }]}>{t('login.noneOnThisDevice')}</Text>}
          {onThisDevice.map((account) => (
            <ListRow key={account.id} title={account.displayName} subtitle={`@${account.username}`} onPress={() => setUsername(account.username)} />
          ))}
        </View>
      )}

      <Button label={t('login.selfTest')} onPress={() => router.push('/selftest')} kind="text" />
    </Screen>
  );
}
