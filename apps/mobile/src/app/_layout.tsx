import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';

import { BackArrow } from '@/components/BackArrow';
import { NoticeBanner } from '@/components/NoticeBanner';
import { t } from '@/i18n/strings';
import { SessionProvider, useSession } from '@/lib/session';
import { TasksProvider } from '@/lib/tasks';
import { useTheme } from '@/theme';

/** For the two screens that come first, with an account and without one: there is nothing to go back to, so they have no arrow. */
const NO_ARROW = { headerLeft: () => null, headerBackVisible: false };

function Screens() {
  const theme = useTheme();
  const { session } = useSession();
  // Nothing is shown until the stored session has been read, so that no screen flashes by.
  if (session === undefined) return null;
  const loggedIn = session !== null;

  const screens = (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.surface },
        headerTintColor: theme.text,
        contentStyle: { backgroundColor: theme.background },
        // Every screen has the arrow, also a screen that is added later. The arrow that the stack draws
        // by itself is not used: it is missing whenever the screen has no other screen under it.
        headerLeft: () => <BackArrow />,
      }}>
      <Stack.Protected guard={loggedIn}>
        <Stack.Screen name="index" options={{ title: t('tasks.title'), ...NO_ARROW }} />
        <Stack.Screen name="task/new" options={{ title: t('newTask.title') }} />
        <Stack.Screen name="task/[id]" options={{ title: t('task.title') }} />
        <Stack.Screen name="task/handover/[id]" options={{ title: t('handover.title') }} />
        <Stack.Screen name="inbox" options={{ title: t('inbox.title') }} />
        <Stack.Screen name="people" options={{ title: t('people.title') }} />
        <Stack.Screen name="groups/index" options={{ title: t('groups.title') }} />
        <Stack.Screen name="groups/new" options={{ title: t('newGroup.title') }} />
        <Stack.Screen name="groups/[id]" options={{ title: t('group.title') }} />
        <Stack.Screen name="person/[id]" options={{ title: t('person.title') }} />
        <Stack.Screen name="profile" options={{ title: t('profile.title') }} />
        <Stack.Screen name="log" options={{ title: t('log.title') }} />
      </Stack.Protected>
      <Stack.Protected guard={!loggedIn}>
        <Stack.Screen name="login" options={{ title: t('login.title'), ...NO_ARROW }} />
        <Stack.Screen name="register" options={{ title: t('register.title') }} />
      </Stack.Protected>
      <Stack.Screen name="selftest" options={{ title: t('selftest.title') }} />
    </Stack>
  );

  // The tasks belong to one account. Another account that logs in starts from nothing.
  // The banner comes after the screens, so it is drawn over whichever of them is open.
  return session ? (
    <TasksProvider key={session.account.id} session={session}>
      <View style={styles.fill}>
        {screens}
        <NoticeBanner />
      </View>
    </TasksProvider>
  ) : (
    screens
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

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
