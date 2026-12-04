import { StyleSheet, Text } from 'react-native';

import { Radius, Spacing, Type, useTheme } from '@/theme';

type Props = {
  text: string;
  tone: 'neutral' | 'info' | 'success' | 'warning' | 'error';
  /** Filled for what is finished, outlined for what still waits for something. The shape says it without colour. */
  filled?: boolean;
};

/** The state of a thing, always in words. */
export function StatusLabel({ text, tone, filled = false }: Props) {
  const theme = useTheme();
  const colors = {
    neutral: { strong: theme.textSecondary, container: theme.neutralContainer, onContainer: theme.text },
    info: { strong: theme.primary, container: theme.primaryContainer, onContainer: theme.onPrimaryContainer },
    success: { strong: theme.success, container: theme.successContainer, onContainer: theme.onSuccessContainer },
    warning: { strong: theme.warning, container: theme.warningContainer, onContainer: theme.onWarningContainer },
    error: { strong: theme.error, container: theme.errorContainer, onContainer: theme.onErrorContainer },
  }[tone];
  return (
    <Text
      style={[
        Type.caption,
        styles.label,
        filled ? { color: colors.onContainer, backgroundColor: colors.container, borderColor: colors.container } : { color: colors.strong, borderColor: colors.strong },
      ]}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  label: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: Radius.label, paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, overflow: 'hidden' },
});
