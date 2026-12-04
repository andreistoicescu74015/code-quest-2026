import { StyleSheet, Text, View } from 'react-native';

import { Radius, Spacing, Type, useTheme } from '@/theme';

type Props = { kind: 'error' | 'warning' | 'info'; text: string };

/** A message that belongs to the whole screen. A message about one field goes under that field. */
export function Banner({ kind, text }: Props) {
  const theme = useTheme();
  const colors = {
    error: { background: theme.errorContainer, text: theme.onErrorContainer },
    warning: { background: theme.warningContainer, text: theme.onWarningContainer },
    info: { background: theme.primaryContainer, text: theme.onPrimaryContainer },
  }[kind];
  return (
    <View accessibilityRole="alert" style={[styles.banner, { backgroundColor: colors.background }]}>
      <Text style={[Type.small, { color: colors.text }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: Radius.control, padding: Spacing.three },
});
