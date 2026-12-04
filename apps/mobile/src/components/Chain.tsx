import { MOST_DELEGATIONS } from '@cq/protocol';
import type { Account, TaskView } from '@cq/protocol';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ChainLabel, ChainNode, GroupNode, labelOf } from '@/components/ChainNode';
import { t } from '@/i18n/strings';
import { chainRows, heldBy, INDENT, NODE, NODE_CENTRE } from '@/lib/chain';
import type { ChainRow } from '@/lib/chain';
import { formatTime } from '@/lib/format';
import { Radius, Spacing, Type, useTheme } from '@/theme';

/** The sizes of the meter and of a row that the scale of the theme does not have. */
const METER_HEIGHT = 48;
const BAR_WIDTH = 96;
const ROW_HEIGHT = 2 * NODE_CENTRE;
const TEXT_INSET = 6;
const CHEVRON = 24;

/** Gives the name of an account as the screen shows it. */
type NameOf = (accountId: string) => string;

type Props = {
  task: TaskView;
  accounts: Record<string, Account>;
  name: NameOf;
};

/** Who has the task now, as one text: the names of the accounts, and each group that has it in place of its members. */
export function holderNames(task: TaskView, name: NameOf): string {
  return heldBy(task)
    .map((holder) => (holder.type === 'group' ? t('chain.group', { name: holder.name }) : name(holder.id)))
    .join(', ');
}

/** The second line of a row: how the account got the task, from whom and when, or why the hand-over to it was rejected. */
function secondLine(row: ChainRow, name: NameOf): string {
  const time = formatTime(row.at);
  if (row.from === null) return t('chain.created', { time });
  if (row.rejection) return t('chain.refused', { name: name(row.from), time, reason: t(`rejection.${row.rejection}`) });
  if (row.through !== null) return row.mode === 'done' ? t('chain.member.completed', { time, group: row.through }) : t('chain.member', { group: row.through });
  return t(row.how === 'assignment' ? 'chain.assigned' : 'chain.delegated', { name: name(row.from), time });
}

/**
 * The chain in words, for a screen reader: a sentence for every hand-over of the tree and for the completion,
 * in the order of the events, then who has the task while it is not completed, then how many of the delegations are used.
 */
export function chainWords(task: TaskView, name: NameOf): string {
  const steps = chainRows(task, name)
    // A member has no hand-over of its own: the sentence of its group stands for it.
    .filter((row) => row.how !== 'member')
    .map((row) => {
      if (row.from === null) return { seq: row.seq, text: t('task.history.create', { name: name(row.account) }) };
      const values = { name: name(row.from), target: row.group ? t('chain.group', { name: row.group.name }) : name(row.account) };
      if (row.rejection) return { seq: row.seq, text: t('chain.words.rejected', { ...values, reason: t(`rejection.${row.rejection}`) }) };
      return { seq: row.seq, text: t(row.how === 'assignment' ? 'task.history.assign' : 'task.history.delegate', values) };
    });
  if (task.completion) steps.push({ seq: task.completion.seq, text: t('task.history.complete', { name: name(task.completion.by) }) });
  const sentences = steps.sort((a, b) => a.seq - b.seq).map((step) => step.text);
  if (!task.completion) sentences.push(t('task.heldBy', { names: holderNames(task, name) }));
  sentences.push(t('task.delegations', { used: task.delegationsUsed, most: MOST_DELEGATIONS }));
  return `${sentences.join('. ')}.`;
}

function Row({ row, accounts, name, onToggle }: { row: ChainRow; accounts: Record<string, Account>; name: NameOf; onToggle: () => void }) {
  const theme = useTheme();
  // A marked row stands on a band, and its texts take the colour that reads on the band.
  const band =
    row.mode === 'current'
      ? { fill: theme.primaryContainer, text: theme.onPrimaryContainer }
      : row.mode === 'done'
        ? { fill: theme.successContainer, text: theme.onSuccessContainer }
        : null;
  const lines = { route: theme.text, side: theme.outline, rejected: theme.error };
  const indent = row.depth * INDENT;
  const title = row.group ? row.group.name : name(row.account);
  const agent = accounts[row.account]?.kind === 'agent';
  const second = secondLine(row, name);
  // The row of a group says which version of the roster the hand-over carried.
  const roster = row.group ? t('chain.roster', { version: row.group.version }) : null;
  const said = [row.group ? `${title}, ${t('chain.group.tag')}` : agent ? `${title} ${t('chain.agent')}` : title, second, roster, row.mode !== 'plain' && labelOf(row.mode)].filter(Boolean).join(', ');

  const content = (
    <>
      {/* The band comes first and the lines next, so that the node and the texts are painted over them. */}
      {band && <View style={[styles.band, { left: indent - Spacing.one, backgroundColor: band.fill }]} />}
      {row.segments.map((segment, index) => (
        <View
          key={index}
          style={[
            styles.line,
            { left: segment.left, top: segment.top, width: segment.width, backgroundColor: lines[segment.role] },
            segment.height === null ? styles.toBottom : { height: segment.height },
          ]}
        />
      ))}
      {/* The indent is a margin of the node, so that the lines are measured from the edge of the row at any depth. */}
      <View style={[styles.slot, { marginLeft: indent }]}>
        {row.group ? (
          // The ring of the front circle takes the colour that is behind the node.
          <GroupNode name={row.group.name} mode={row.mode} behind={band?.fill ?? theme.background} />
        ) : (
          <ChainNode accountId={row.account} accounts={accounts} mode={row.mode} />
        )}
      </View>
      <View style={styles.text}>
        <View style={styles.first}>
          <Text style={[Type.body, { color: band?.text ?? theme.text }]}>{title}</Text>
          {agent && <Text style={[Type.small, { color: band?.text ?? theme.textSecondary }]}>{t('chain.agent')}</Text>}
          {row.mode !== 'plain' && <ChainLabel mode={row.mode} />}
        </View>
        <Text style={[Type.small, styles.digits, { color: row.rejection ? theme.error : (band?.text ?? theme.textSecondary) }]}>{second}</Text>
        {roster !== null && <Text style={[Type.small, styles.digits, { color: band?.text ?? theme.textSecondary }]}>{roster}</Text>}
      </View>
      {/* The chevron points down while the members are hidden and up while they are shown. */}
      {row.group && !row.rejection && (
        <View style={styles.chevron}>
          <View style={[styles.arrowhead, { borderColor: band?.text ?? theme.textSecondary, transform: [{ rotate: row.group.open ? '225deg' : '45deg' }] }]} />
        </View>
      )}
    </>
  );

  // Only the row of an accepted hand-over to a group can be pressed: it shows and hides the members of the group.
  if (!row.group || row.rejection) {
    return (
      <View testID="chain-row" accessible accessibilityLabel={said} style={styles.row}>
        {content}
      </View>
    );
  }
  return (
    <Pressable testID="chain-row" accessibilityRole="button" accessibilityLabel={said} accessibilityState={{ expanded: row.group.open }} onPress={onToggle} style={styles.row}>
      {content}
    </Pressable>
  );
}

/**
 * The chain of a task as a tree: who gave the task to whom and when, who has it now or who
 * completed it, and how many of the delegations are used.
 */
export function Chain({ task, accounts, name }: Props) {
  const theme = useTheme();
  // The positions of the group hand-overs whose row the user pressed.
  const [toggled, setToggled] = useState<ReadonlySet<number>>(new Set());
  const toggle = (seq: number) =>
    setToggled((held) => {
      const next = new Set(held);
      if (!next.delete(seq)) next.add(seq);
      return next;
    });
  return (
    <View>
      <Text style={[Type.label, { color: theme.textSecondary }]}>{t('chain.title')}</Text>
      <View testID="chain-meter" style={styles.meter}>
        <Text style={[Type.label, styles.count, { color: theme.text }]}>{t('task.delegations', { used: task.delegationsUsed, most: MOST_DELEGATIONS })}</Text>
        <View style={styles.bar}>
          {Array.from({ length: MOST_DELEGATIONS }, (_, index) => (
            <View key={index} style={[styles.piece, index < task.delegationsUsed ? { backgroundColor: theme.text, borderColor: theme.text } : { borderColor: theme.outline }]} />
          ))}
        </View>
      </View>
      {/* A row is one stop for a screen reader. The whole chain, as sentences, is the label of the tree. */}
      <View testID="chain-tree" accessibilityLabel={chainWords(task, name)}>
        {chainRows(task, name, toggled).map((row) => (
          <Row key={row.key} row={row} accounts={accounts} name={name} onToggle={() => toggle(row.seq)} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  meter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: Spacing.three,
    rowGap: Spacing.two,
    minHeight: METER_HEIGHT,
    paddingVertical: Spacing.one,
  },
  // The text is never squeezed: at a large font size the bar drops under it.
  count: { flexShrink: 0, maxWidth: '100%' },
  bar: { flexDirection: 'row', gap: Spacing.one, width: BAR_WIDTH, height: Spacing.two },
  // A used piece is full and a free one is empty. Both have the border, so that the three are equally wide.
  piece: { flex: 1, borderWidth: 1, borderRadius: Radius.label },
  row: { flexDirection: 'row', alignItems: 'flex-start', minHeight: ROW_HEIGHT },
  // At depth 0 the band starts outside the row, in the padding of the screen.
  band: { position: 'absolute', top: Spacing.one, bottom: Spacing.one, right: 0, borderRadius: Radius.control },
  line: { position: 'absolute' },
  toBottom: { bottom: 0 },
  slot: { width: Spacing.eight, paddingTop: NODE_CENTRE - NODE / 2 },
  // The padding on the right keeps a line that fills the row away from the edge of the band.
  text: { flex: 1, minHeight: ROW_HEIGHT, paddingVertical: TEXT_INSET, paddingHorizontal: Spacing.two, justifyContent: 'center' },
  first: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: Spacing.two, rowGap: Spacing.half },
  digits: { fontVariant: ['tabular-nums'] },
  chevron: { width: CHEVRON, height: CHEVRON, marginLeft: Spacing.two, marginRight: Spacing.two, marginTop: NODE_CENTRE - CHEVRON / 2, alignItems: 'center', justifyContent: 'center' },
  // An arrowhead: the right and the bottom side of a box, turned to point down or up.
  arrowhead: { width: 8, height: 8, borderRightWidth: 2, borderBottomWidth: 2 },
});
