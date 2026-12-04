import { fingerprintOf } from '@cq/protocol';
import { StyleSheet, Text, View } from 'react-native';

import { t } from '@/i18n/strings';
import { Radius, Spacing, Type, useTheme } from '@/theme';

/** The fingerprint of an account's signing key: 8 groups of 4 hexadecimal digits, on two lines, for two people to compare. */
export function Fingerprint({ accountId }: { accountId: string }) {
  const theme = useTheme();
  const groups = fingerprintOf(accountId).split(' ');
  return (
    <View style={styles.block}>
      <Text style={[Type.label, { color: theme.textSecondary }]}>{t('person.fingerprint')}</Text>
      <View style={[styles.digits, { backgroundColor: theme.neutralContainer }]}>
        <Text selectable style={[Type.mono, styles.line, { color: theme.text }]}>
          {groups.slice(0, 4).join('  ')}
        </Text>
        <Text selectable style={[Type.mono, styles.line, { color: theme.text }]}>
          {groups.slice(4).join('  ')}
        </Text>
      </View>
      <Text style={[Type.small, { color: theme.textSecondary }]}>{t('person.fingerprint.help')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.two },
  digits: { borderRadius: Radius.control, padding: Spacing.four, gap: Spacing.one, alignItems: 'center' },
  line: { fontSize: 18, lineHeight: 26 },
});
