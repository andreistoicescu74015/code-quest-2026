import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Spacing, TOUCH_TARGET, Type, useTheme } from '@/theme';

type Props = {
  title: string;
  subtitle?: string;
  /** A short text on the right, such as a kind or a state. */
  note?: string;
  onPress?: () => void;
};

export function ListRow({ title, subtitle, note, onPress }: Props) {
  const theme = useTheme();
  const content = (
    <>
      <View style={styles.text}>
        <Text style={[Type.body, { color: theme.text }]}>{title}</Text>
        {subtitle !== undefined && <Text style={[Type.small, { color: theme.textSecondary }]}>{subtitle}</Text>}
      </View>
      {note !== undefined && <Text style={[Type.caption, { color: theme.textSecondary }]}>{note}</Text>}
    </>
  );
  const style = [styles.row, { backgroundColor: theme.surface, borderColor: theme.outlineVariant }];
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <Pressable accessibilityRole="button" android_ripple={{ color: theme.outlineVariant }} onPress={onPress} style={style}>
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    borderBottomWidth: 1,
  },
  text: { flex: 1, gap: Spacing.half },
});
