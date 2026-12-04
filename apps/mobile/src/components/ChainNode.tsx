import type { Account } from '@cq/protocol';
import { StyleSheet, Text, View } from 'react-native';

import { t } from '@/i18n/strings';
import { GROUP_NODE, NODE } from '@/lib/chain';
import type { NodeMode } from '@/lib/chain';
import { Radius, Spacing, Type, useTheme } from '@/theme';

/** The sizes of a node and of a label that the scale of the theme does not have. */
const RING = 2;
const LABEL_HEIGHT = 24;
const LABEL_LEFT = 6;
const GLYPH = 16;

type NodeProps = {
  accountId: string;
  accounts: Record<string, Account>;
  mode: NodeMode;
};

/** The two capitals of a name: the first letters of its first two words, or the first two letters of its only word. */
function initialsOf(name: string): string {
  // Only the letters and digits of a word count, so that a bracket is never an initial. A name with a hyphen is one word.
  const words = name
    .split(/\s+/)
    .map((word) => word.match(/[\p{L}\p{N}]/gu) ?? [])
    .filter((letters) => letters.length > 0);
  const letters = words.length > 1 ? [words[0][0], words[1][0]] : (words[0] ?? [...name]).slice(0, 2);
  return letters.join('').toUpperCase();
}

/**
 * An account as a node of the chain, the same on the task screen and on the card of the list.
 * The shape says what the account is: a circle for a person, a rounded square for an agent.
 * The colours say where the task stands with it.
 */
export function ChainNode({ accountId, accounts, mode }: NodeProps) {
  const theme = useTheme();
  const account = accounts[accountId];
  const colors = {
    plain: { fill: theme.neutralContainer, text: theme.text },
    current: { fill: theme.primary, text: theme.onPrimary },
    done: { fill: theme.success, text: theme.surface },
    rejected: { fill: 'transparent', text: theme.error },
  }[mode];
  const shape = { borderRadius: account?.kind === 'agent' ? Radius.label : NODE / 2 };
  return (
    <View style={[styles.node, shape, { backgroundColor: colors.fill }]}>
      {/* The ring of a rejected node is a view of its own, so that it takes no room from the initials. */}
      {mode === 'rejected' && <View style={[StyleSheet.absoluteFill, shape, { borderWidth: RING, borderColor: theme.error }]} />}
      {/* Hidden from a screen reader, which says the name instead. An account whose keys are not on this device shows the start of its id. */}
      <Text aria-hidden maxFontSizeMultiplier={1} style={[Type.caption, styles.initials, { color: colors.text }]}>
        {account ? initialsOf(account.displayName) : accountId.slice(0, 2)}
      </Text>
    </View>
  );
}

/**
 * A group as a node: two circles, the one behind moved to the right, with the initials of its name.
 * The ring of the front circle has the colour of what is behind the node, so that the two circles read apart.
 */
export function GroupNode({ name, mode, behind }: { name: string; mode: NodeMode; behind: string }) {
  const theme = useTheme();
  const colors = {
    plain: { fill: theme.neutralContainer, text: theme.text },
    current: { fill: theme.primary, text: theme.onPrimary },
    done: { fill: theme.success, text: theme.surface },
    rejected: { fill: 'transparent', text: theme.error },
  }[mode];
  const ring = mode === 'rejected' ? theme.error : behind;
  return (
    <View style={styles.group}>
      <View style={[styles.node, styles.back, { backgroundColor: colors.fill }, mode === 'rejected' && { borderWidth: RING, borderColor: theme.error }]} />
      <View style={[styles.node, styles.front, { backgroundColor: mode === 'rejected' ? behind : colors.fill }]}>
        <View style={[StyleSheet.absoluteFill, styles.round, { borderWidth: RING, borderColor: ring }]} />
        <Text aria-hidden maxFontSizeMultiplier={1} style={[Type.caption, styles.initials, { color: colors.text }]}>
          {initialsOf(name)}
        </Text>
      </View>
    </View>
  );
}

type Marked = Exclude<NodeMode, 'plain'>;

/** The words of the label that a marked row of the tree carries. */
export function labelOf(mode: Marked): string {
  return t(({ current: 'chain.here', done: 'status.completed', rejected: 'chain.rejected' } as const)[mode]);
}

/**
 * What a row of the tree says about its account: it has the task now, it completed it, or the
 * hand-over to it was rejected. Each label has its own shape in front of the words, so that none is told by colour alone.
 */
export function ChainLabel({ mode }: { mode: Marked }) {
  const theme = useTheme();
  const colors = {
    current: { border: theme.primary, fill: 'transparent', text: theme.primary },
    done: { border: theme.success, fill: theme.success, text: theme.surface },
    rejected: { border: theme.errorContainer, fill: theme.errorContainer, text: theme.onErrorContainer },
  }[mode];
  return (
    <View style={[styles.label, { borderColor: colors.border, backgroundColor: colors.fill }]}>
      <View style={styles.glyph}>
        {mode === 'current' && <View style={[styles.arrow, { borderLeftColor: colors.text }]} />}
        {mode === 'done' && <View style={[styles.check, { borderColor: colors.text }]} />}
        {mode === 'rejected' && (
          <View style={[styles.barred, { borderColor: colors.text }]}>
            <View style={[styles.bar, { backgroundColor: colors.text }]} />
          </View>
        )}
      </View>
      <Text style={[Type.label, { color: colors.text }]}>{labelOf(mode)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  node: { width: NODE, height: NODE, justifyContent: 'center' },
  group: { width: GROUP_NODE, height: NODE },
  round: { borderRadius: NODE / 2 },
  back: { position: 'absolute', left: GROUP_NODE - NODE, borderRadius: NODE / 2 },
  front: { position: 'absolute', left: 0, borderRadius: NODE / 2 },
  // As wide as the node, so that two wide capitals stay on one line.
  initials: { width: NODE, textAlign: 'center' },
  label: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
    minHeight: LABEL_HEIGHT,
    paddingLeft: LABEL_LEFT,
    paddingRight: Spacing.two,
    paddingVertical: 1,
    borderWidth: 1,
    borderRadius: Radius.label,
  },
  // The shapes are drawn from views, each in a box of the same size, and keep that size at any font size.
  glyph: { width: GLYPH, height: GLYPH, alignItems: 'center', justifyContent: 'center' },
  // A triangle that points right: a view of no size shows only its left border, cut on a slant by the transparent borders above and below.
  arrow: { width: 0, height: 0, borderLeftWidth: 8, borderTopWidth: 5, borderBottomWidth: 5, borderTopColor: 'transparent', borderBottomColor: 'transparent' },
  // A check mark: the right and the bottom side of a box, turned by 45 degrees.
  check: { width: 5, height: 9, borderRightWidth: 2, borderBottomWidth: 2, marginTop: -2, transform: [{ rotate: '45deg' }] },
  // A circle with a bar across it.
  barred: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, justifyContent: 'center', transform: [{ rotate: '45deg' }] },
  bar: { height: 2 },
});
