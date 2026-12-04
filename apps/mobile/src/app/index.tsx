import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { t } from '@/i18n/strings';
import { withSession } from '@/lib/session';
import { Spacing, Type, useTheme } from '@/theme';

// The first screen after login. The list of tasks will take its place here.
export default withSession(function HomeScreen({ session }) {
  const theme = useTheme();
  const router = useRouter();
  return (
    <Screen padded={false}>
      <View style={styles.head}>
        <Text style={[Type.title, { color: theme.text }]}>{t('home.greeting', { name: session.account.displayName })}</Text>
        <Text style={[Type.small, { color: theme.textSecondary }]}>@{session.account.username}</Text>
      </View>
      <ListRow title={t('home.people')} subtitle={t('home.people.sub')} onPress={() => router.push('/people')} />
      <ListRow title={t('home.profile')} subtitle={t('home.profile.sub')} onPress={() => router.push('/profile')} />
      <ListRow title={t('home.selfTest')} subtitle={t('home.selfTest.sub')} onPress={() => router.push('/selftest')} />
    </Screen>
  );
});

const styles = StyleSheet.create({
  head: { padding: Spacing.four, gap: Spacing.one },
});
