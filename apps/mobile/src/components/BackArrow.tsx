import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { t } from '@/i18n/strings';
import { useGoBack, useHardwareBack } from '@/lib/back';
import { Radius, Spacing, TOUCH_TARGET, useTheme } from '@/theme';

/** The sizes of the arrow that the scale of the theme does not have. */
const GLYPH = 24;
const LINE = 2;
const HEAD = 10;

/**
 * The arrow at the left of a header. The stack gives it to every screen, so it is there also when
 * the screen was opened by its address and has no screen under it. On a screen that has the arrow,
 * the back button of Android does the same.
 */
export function BackArrow() {
  const theme = useTheme();
  const goBack = useGoBack();
  useHardwareBack();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('nav.back')}
      android_ripple={{ color: theme.outlineVariant }}
      onPress={goBack}
      style={styles.button}>
      <View style={styles.glyph}>
        <View style={[styles.shaft, { backgroundColor: theme.text }]} />
        <View style={[styles.head, { borderColor: theme.text }]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The arrow stands at the start of its touch target, in line with the content of the screen under it.
  // The header of the phone already keeps that distance from the edge. The one of the browser starts at the edge.
  button: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    justifyContent: 'center',
    borderRadius: Radius.control,
    overflow: 'hidden',
    marginLeft: Platform.OS === 'web' ? Spacing.four : 0,
  },
  // The shapes are drawn from views, in a box that keeps its size at any font size.
  glyph: { width: GLYPH, height: GLYPH },
  shaft: { position: 'absolute', left: 5, top: (GLYPH - LINE) / 2, width: 15, height: LINE },
  // The head: the left and the bottom side of a box, turned by 45 degrees, so that its corner points left.
  head: { position: 'absolute', left: 6, top: (GLYPH - HEAD) / 2, width: HEAD, height: HEAD, borderLeftWidth: LINE, borderBottomWidth: LINE, transform: [{ rotate: '45deg' }] },
});
