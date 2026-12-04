import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { t } from '@/i18n/strings';
import { SessionProvider, useSession } from '@/lib/session';
import { useTheme } from '@/theme';

function Screens() {
  const theme = useTheme();
  const { session } = useSession();
  // Nothing is shown until the stored session has been read, so that no screen flashes by.
  if (session === undefined) return null;
  const loggedIn = session !== null;

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.surface },
        headerTintColor: theme.text,
        contentStyle: { backgroundColor: theme.background },
      }}>
      <Stack.Protected guard={loggedIn}>
        <Stack.Screen name="index" options={{ title: t('app.name') }} />
        <Stack.Screen name="people" options={{ title: t('people.title') }} />
        <Stack.Screen name="person/[id]" options={{ title: t('person.title') }} />
        <Stack.Screen name="profile" options={{ title: t('profile.title') }} />
      </Stack.Protected>
      <Stack.Protected guard={!loggedIn}>
        <Stack.Screen name="login" options={{ title: t('login.title') }} />
        <Stack.Screen name="register" options={{ title: t('register.title') }} />
      </Stack.Protected>
      <Stack.Screen name="selftest" options={{ title: t('selftest.title') }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SessionProvider>
      <StatusBar style="auto" />
      <Screens />
    </SessionProvider>
  );
}
