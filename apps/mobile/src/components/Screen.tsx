import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';

import { Spacing } from '@/theme';

/** The frame of a screen: it scrolls, keeps its content clear of the keyboard, and lets a tap on a button through while the keyboard is open. */
export function Screen({ children, padded = true }: { children: ReactNode; padded?: boolean }) {
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.fill}>
      <ScrollView contentContainerStyle={padded ? styles.padded : undefined} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  padded: { padding: Spacing.four, gap: Spacing.four },
});
