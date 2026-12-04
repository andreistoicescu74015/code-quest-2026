import { Username } from '@cq/protocol';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorText, t } from '@/i18n/strings';
import { ApiFailure } from '@/lib/api';
import { useSession } from '@/lib/session';

const SHORTEST_PASSWORD = 8;

export default function RegisterScreen() {
  const router = useRouter();
  const { register } = useSession();
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const name = username.trim().toLowerCase();
  // Each field says what is wrong with it, but only after the first attempt to send the form.
  const problems = {
    username: Username.safeParse(name).success ? undefined : t('error.username.format'),
    displayName: displayName.trim() === '' ? t('error.displayName.empty') : undefined,
    password: password.length < SHORTEST_PASSWORD ? t('error.password.short') : undefined,
  };

  const submit = async () => {
    setChecked(true);
    if (problems.username || problems.displayName || problems.password) return;
    setBusy(true);
    setError(null);
    try {
      await register(name, displayName.trim(), password);
    } catch (failure) {
      setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
      setBusy(false);
    }
  };

  return (
    <Screen>
      {error !== null && <Banner kind="error" text={error} />}
      <TextField
        label={t('login.username')}
        value={username}
        onChangeText={setUsername}
        help={t('register.username.help')}
        error={checked ? problems.username : undefined}
        plain
      />
      <TextField label={t('register.displayName')} value={displayName} onChangeText={setDisplayName} error={checked ? problems.displayName : undefined} />
      <TextField
        label={t('login.password')}
        value={password}
        onChangeText={setPassword}
        help={t('register.password.help')}
        error={checked ? problems.password : undefined}
        secret
        onSubmit={submit}
      />
      <Banner kind="info" text={t('register.keysNote')} />
      <Button label={t('register.submit')} onPress={submit} loading={busy} />
      <Button label={t('register.toLogin')} onPress={() => router.back()} kind="text" />
    </Screen>
  );
}
