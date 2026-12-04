import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Fingerprint } from '@/components/Fingerprint';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { errorText, t } from '@/i18n/strings';
import { closeAccount, tasksHeldBy } from '@/lib/closing';
import { formatDateTime } from '@/lib/format';
import { useSession, withSession } from '@/lib/session';
import { useTasks } from '@/lib/tasks';
import { Radius, Spacing, Type, useTheme } from '@/theme';

const WHAT_CLOSING_DOES = ['keys', 'login', 'name', 'signed', 'tasks'] as const;

export default withSession(function ProfileScreen({ session }) {
  const theme = useTheme();
  const router = useRouter();
  const { logout, endSession } = useSession();
  const { tasks, refresh } = useTasks();
  const [busy, setBusy] = useState(false);
  // Closing asks for a confirmation on this screen: the first press shows what it does, the second one does it.
  const [closing, setClosing] = useState<'idle' | 'asked' | 'sending'>('idle');
  const [failure, setFailure] = useState<string | null>(null);
  const { account } = session;
  // Read from the tasks at each drawing, so the list empties when the user comes back from handing a task over or completing it.
  const held = tasksHeldBy(account.id, tasks);

  const close = async () => {
    setClosing('sending');
    setFailure(null);
    const result = await closeAccount({ session, refresh, endSession });
    // A closed account has no session any more, and this screen is gone with it.
    if (result.outcome === 'closed') return;
    if (result.outcome === 'failed') {
      setFailure(result.code === 'network' ? t('profile.close.unreachable') : t('profile.close.failed', { reason: errorText(result.code) }));
    }
    setClosing('asked');
  };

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

      {/* Apart from the rest of the screen: the one action here that cannot be undone. */}
      <View style={[styles.closing, { borderColor: theme.outlineVariant }]}>
        {closing === 'idle' && (
          <>
            <Text style={[Type.small, { color: theme.textSecondary }]}>{t('profile.close.note')}</Text>
            <Button
              label={t('profile.close')}
              kind="danger"
              onPress={() => {
                setFailure(null);
                setClosing('asked');
              }}
            />
          </>
        )}
        {closing !== 'idle' && failure !== null && <Banner kind="error" text={failure} />}
        {closing !== 'idle' && held.length > 0 && (
          <>
            <Banner kind="warning" text={t('profile.close.holds')} />
            <View>
              {held.map((task) => (
                <ListRow
                  key={task.taskId}
                  title={task.title}
                  subtitle={t('task.deadline', { time: formatDateTime(task.deadline) })}
                  onPress={() => router.push(`/task/${task.taskId}`)}
                />
              ))}
            </View>
          </>
        )}
        {closing !== 'idle' && held.length === 0 && (
          <>
            <View accessibilityRole="alert" style={[styles.what, { backgroundColor: theme.warningContainer }]}>
              <Text style={[Type.label, { color: theme.onWarningContainer }]}>{t('profile.close.what')}</Text>
              {WHAT_CLOSING_DOES.map((point) => (
                <Text key={point} style={[Type.small, { color: theme.onWarningContainer }]}>
                  {t(`profile.close.what.${point}`)}
                </Text>
              ))}
            </View>
            <Button label={t('profile.close.confirm')} kind="danger" loading={closing === 'sending'} onPress={close} />
          </>
        )}
        {closing !== 'idle' && <Button label={t('profile.close.cancel')} kind="text" disabled={closing === 'sending'} onPress={() => setClosing('idle')} />}
      </View>
    </Screen>
  );
});

const styles = StyleSheet.create({
  closing: { borderTopWidth: 1, marginTop: Spacing.four, paddingTop: Spacing.six, gap: Spacing.four },
  what: { borderRadius: Radius.control, padding: Spacing.three, gap: Spacing.one },
});
