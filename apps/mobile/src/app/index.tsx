import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { t } from '@/i18n/strings';
import { Radius, Spacing, TOUCH_TARGET, Type, useTheme } from '@/theme';

// The first screen until accounts exist: it leads to the self-test.
export default function HomeScreen() {
  const theme = useTheme();
  return (
    <View style={styles.screen}>
      <Text style={[Type.body, { color: theme.text }]}>{t('home.body')}</Text>
      <Link href="/selftest" asChild>
        <Pressable
          accessibilityRole="button"
          android_ripple={{ color: theme.onPrimary }}
          style={[styles.button, { backgroundColor: theme.primary }]}>
          <Text style={[Type.label, { color: theme.onPrimary }]}>{t('home.openSelfTest')}</Text>
        </Pressable>
      </Link>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: Spacing.four, gap: Spacing.six },
  button: {
    minHeight: TOUCH_TARGET,
    borderRadius: Radius.control,
    paddingHorizontal: Spacing.six,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
