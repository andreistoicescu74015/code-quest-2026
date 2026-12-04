import { MOST_DELEGATIONS } from '@cq/protocol';
import type { Account, TaskView } from '@cq/protocol';
import { StyleSheet, Text, View } from 'react-native';

import { ChainNode, GroupNode } from '@/components/ChainNode';
import { t } from '@/i18n/strings';
import { chainStrip } from '@/lib/chain';
import { Radius, Spacing, Type, useTheme } from '@/theme';

/** The sizes of the strip that the scale of the theme does not have. */
const STRIP_HEIGHT = 28;
const CHIP_HEIGHT = 20;

type Props = {
  task: TaskView;
  accounts: Record<string, Account>;
};

/**
 * The chain of a task on one line, for the card of the list: the route from the creator to the
 * account that received the task last, or to the one that completed it, then how many of the
 * delegations are used. A branch that leaves the route is a count of its accounts.
 * The strip keeps its height at any font size, so its texts do not scale. The card says the same chain in words.
 */
export function ChainStrip({ task, accounts }: Props) {
  const theme = useTheme();
  return (
    <View testID="chain-strip" style={styles.strip}>
      {chainStrip(task).map((item, index) => {
        if (item.type === 'node') return <ChainNode key={index} accountId={item.account} accounts={accounts} mode={item.mode} />;
        // The strip stands on a card, whose colour is the one behind the node.
        if (item.type === 'group') return <GroupNode key={index} name={item.name} mode={item.mode} behind={theme.surface} />;
        if (item.type === 'link') return <View key={index} style={[styles.link, { backgroundColor: theme.outline }]} />;
        return (
          <View key={index} style={[styles.chip, { borderColor: theme.outline }]}>
            <Text maxFontSizeMultiplier={1} style={[Type.caption, { color: theme.textSecondary }]}>
              {t('chain.more', { count: item.count })}
            </Text>
          </View>
        );
      })}
      <Text maxFontSizeMultiplier={1} style={[Type.label, styles.counter, { color: theme.textSecondary }]}>
        {t('chain.counter', { used: task.delegationsUsed, most: MOST_DELEGATIONS })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { height: STRIP_HEIGHT, flexDirection: 'row', alignItems: 'center' },
  link: { width: Spacing.three, height: Spacing.half },
  chip: { height: CHIP_HEIGHT, justifyContent: 'center', paddingHorizontal: Spacing.one, borderWidth: 1, borderRadius: Radius.label },
  counter: { marginLeft: 'auto', paddingLeft: Spacing.two, fontVariant: ['tabular-nums'] },
});
