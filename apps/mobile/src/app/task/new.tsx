import { DESCRIPTION_LENGTH, TITLE_LENGTH } from '@cq/protocol';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorText, t } from '@/i18n/strings';
import type { StringKey } from '@/i18n/strings';
import { ApiFailure } from '@/lib/api';
import { daysFromNow, formatDateTime, parseDateTime } from '@/lib/format';
import { withSession } from '@/lib/session';
import { useTasks } from '@/lib/tasks';
import { Spacing } from '@/theme';

/** Shortcuts for the deadline: a label, and the days and the hour it stands for. */
const SHORTCUTS: [StringKey, number, number][] = [
  ['newTask.today', 0, 18],
  ['newTask.tomorrow', 1, 12],
  ['newTask.inThreeDays', 3, 12],
  ['newTask.inAWeek', 7, 12],
];

export default withSession(function NewTaskScreen() {
  const router = useRouter();
  const { createTask } = useTasks();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deadline, setDeadline] = useState(formatDateTime(daysFromNow(1, 12)));
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const time = parseDateTime(deadline);
  const problems = {
    title: title.trim() === '' ? t('error.title.empty') : undefined,
    deadline: time === null ? t('error.deadline.format') : time < Date.now() ? t('error.deadline.past') : undefined,
  };

  const submit = async () => {
    setChecked(true);
    if (problems.title || problems.deadline || time === null) return;
    setBusy(true);
    setError(null);
    try {
      const taskId = await createTask({ title: title.trim(), description: description.trim(), deadline: time });
      router.replace(`/task/${taskId}`);
    } catch (failure) {
      setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
      setBusy(false);
    }
  };

  return (
    <Screen>
      {error !== null && <Banner kind="error" text={error} />}
      <TextField
        label={t('newTask.name')}
        value={title}
        onChangeText={(text) => setTitle(text.slice(0, TITLE_LENGTH))}
        error={checked ? problems.title : undefined}
      />
      <TextField
        label={t('newTask.description')}
        value={description}
        onChangeText={(text) => setDescription(text.slice(0, DESCRIPTION_LENGTH))}
        multiline
      />
      <TextField
        label={t('newTask.deadline')}
        value={deadline}
        onChangeText={setDeadline}
        help={t('newTask.deadline.help')}
        error={checked ? problems.deadline : undefined}
        plain
      />
      <View style={styles.shortcuts}>
        {SHORTCUTS.map(([label, days, hour]) => (
          <Button key={label} label={t(label)} kind="tonal" onPress={() => setDeadline(formatDateTime(daysFromNow(days, hour)))} />
        ))}
      </View>
      <Banner kind="info" text={t('newTask.encrypted')} />
      <Button label={t('newTask.submit')} onPress={submit} loading={busy} />
    </Screen>
  );
});

const styles = StyleSheet.create({
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
