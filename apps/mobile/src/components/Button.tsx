import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { Radius, Spacing, TOUCH_TARGET, Type, useTheme } from '@/theme';

type Props = {
  label: string;
  onPress: () => void;
  /** A screen has one primary button. Everything else is quieter, and what cannot be undone is `danger`. */
  kind?: 'primary' | 'tonal' | 'text' | 'danger';
  loading?: boolean;
  disabled?: boolean;
};

export function Button({ label, onPress, kind = 'primary', loading = false, disabled = false }: Props) {
  const theme = useTheme();
  const colors = {
    primary: { background: theme.primary, text: theme.onPrimary },
    tonal: { background: theme.primaryContainer, text: theme.onPrimaryContainer },
    text: { background: 'transparent', text: theme.primary },
    danger: { background: theme.error, text: theme.onError },
  }[kind];
  const background = disabled ? theme.disabled : colors.background;
  const text = disabled ? theme.onDisabled : colors.text;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      android_ripple={{ color: text }}
      disabled={disabled || loading}
      onPress={onPress}
      style={[styles.button, { backgroundColor: background }]}>
      {loading ? <ActivityIndicator color={text} /> : <Text style={[Type.label, { color: text }]}>{label}</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: TOUCH_TARGET,
    borderRadius: Radius.control,
    paddingHorizontal: Spacing.six,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
