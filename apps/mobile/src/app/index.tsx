import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TaskCard } from '@/components/TaskCard';
import { t } from '@/i18n/strings';
import { withSession } from '@/lib/session';
import { useTasks } from '@/lib/tasks';
import { Spacing, Type, useTheme } from '@/theme';

// The first screen after login: the tasks the account takes part in.
export default withSession(function TasksScreen({ session }) {
  const theme = useTheme();
  const router = useRouter();
  const { tasks, accounts, state, reload, unread } = useTasks();

  return (
    <Screen>
      <Button label={t('tasks.new')} onPress={() => router.push('/task/new')} />
      {state === 'unreachable' && <Banner kind="warning" text={t('tasks.unreachable')} />}
      {state === 'ready' && tasks.length === 0 && <Text style={[Type.body, { color: theme.textSecondary }]}>{t('tasks.empty')}</Text>}
      {tasks.map((task) => (
        <TaskCard key={task.taskId} task={task} accounts={accounts} myId={session.account.id} onPress={() => router.push(`/task/${task.taskId}`)} />
      ))}
      <View style={styles.links}>
        <View style={styles.link}>
          <Button label={t('tasks.reload')} onPress={() => void reload().catch(() => undefined)} kind="text" />
        </View>
        <View style={styles.link}>
          <Button
            label={unread > 0 ? t('home.inbox.unread', { count: unread }) : t('home.inbox')}
            onPress={() => router.push('/inbox')}
            kind="tonal"
          />
        </View>
        <View style={styles.link}>
          <Button label={t('home.people')} onPress={() => router.push('/people')} kind="tonal" />
        </View>
        <View style={styles.link}>
          <Button label={t('home.groups')} onPress={() => router.push('/groups')} kind="tonal" />
        </View>
        <View style={styles.link}>
          <Button label={t('home.profile')} onPress={() => router.push('/profile')} kind="tonal" />
        </View>
      </View>
    </Screen>
  );
});

const styles = StyleSheet.create({
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  link: { flexGrow: 1 },
});
