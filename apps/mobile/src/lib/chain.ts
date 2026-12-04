// The chain of a task as a drawing: who gave the task to whom, as the rows of a tree for the task
// screen and as a strip of nodes for the card of the list. This file decides where things stand
// and what they mean. The components give them colours and words.

import type { Rejection, TaskView } from '@cq/protocol';

/** How far a row of the tree moves to the right for each level of depth. */
export const INDENT = 20;
/** The width and the height of a node. */
export const NODE = 24;
/** The width of the node of a group: two circles, the one behind moved to the right. */
export const GROUP_NODE = 30;
/** Where the centre of a node stands, measured from the top of its row. */
export const NODE_CENTRE = 28;
/** How thick a line is. */
const LINE = 2;

/**
 * How a node is drawn: `current` for an account that has the task now, `done` for the account that
 * completed it, `rejected` for the recipient of a hand-over that broke a rule.
 */
export type NodeMode = 'plain' | 'current' | 'done' | 'rejected';

/** What a line is: part of the way to a marked node, beside that way, or the end of a rejected hand-over. */
export type LineRole = 'route' | 'side' | 'rejected';

/** A straight piece of a line, placed from the left and the top of its own row. */
export type Segment = {
  left: number;
  top: number;
  width: number;
  /** Null for a piece that goes down to the bottom of the row, however tall the text makes the row. */
  height: number | null;
  role: LineRole;
};

/** A group as the roster of a hand-over names it. */
export type ChainGroup = { id: string; name: string; version: number };

/** One row of the tree: an account or a group, and the event that put it in the chain. */
export type ChainRow = {
  /** Tells the rows apart: an account has more than one when a hand-over to it was rejected, and the members of a group share one event. */
  key: string;
  /** The position of that event in the task. */
  seq: number;
  depth: number;
  /** The account of the row. Empty on the row of a group. */
  account: string;
  /** How the account or the group got the task. A rejected hand-over keeps what it would have been. A member got it through its group. */
  how: 'creation' | 'assignment' | 'delegation' | 'member';
  /** The account that handed the task over. Null for the creator. */
  from: string | null;
  at: number;
  mode: NodeMode;
  /** Why the hand-over was rejected, or null. */
  rejection: Rejection | null;
  /** On the row of a hand-over to a group: the group, and whether the rows of its members are shown. */
  group: (ChainGroup & { open: boolean }) | null;
  /** On the row of a member: the name of the group through which the account received the task. */
  through: string | null;
  segments: Segment[];
};

/**
 * What the strip shows, from left to right. A group is one node. A chip counts the nodes of the
 * branches that leave the route after a node.
 */
export type StripItem =
  | { type: 'node'; account: string; mode: NodeMode }
  | { type: 'group'; name: string; mode: NodeMode }
  | { type: 'link' }
  | { type: 'chip'; count: number };

type Node = Pick<ChainRow, 'key' | 'seq' | 'account' | 'how' | 'from' | 'at' | 'rejection' | 'through'> & {
  group: ChainGroup | null;
  parent: Node | null;
  children: Node[];
};

/** A later piece is painted over an earlier one. The route comes last, so that no other line cuts it where they meet. */
const PAINT_ORDER: Record<LineRole, number> = { rejected: 0, side: 1, route: 2 };

/** The left edge of the line that goes down from the centre of a node at this depth. */
const lineLeft = (depth: number): number => depth * INDENT + (NODE - LINE) / 2;

/**
 * The tree of a task. Every participant is a node under the account that gave it the task. A hand-over
 * to a group is one node, and the members who received the task through it are nodes under that one,
 * in the order of their names, which `nameOf` gives.
 * A rejected hand-over is a leaf under its sender: its one recipient, or the group it named. One whose
 * sender does not take part in the task, or that named an account and gave the key to none or to
 * several, is not in the tree.
 */
function treeOf(task: TaskView, nameOf: (accountId: string) => string): { root: Node; nodes: Map<string, Node> } {
  const root: Node = { key: '0', seq: 0, account: task.creator, how: 'creation', from: null, at: task.createdAt, rejection: null, group: null, through: null, parent: null, children: [] };
  const nodes = new Map([[task.creator, root]]);
  // The hand-overs are in the order of their positions, so the children of a node are too.
  for (const handover of task.handovers) {
    const sender = nodes.get(handover.from);
    if (!sender) continue;
    const event = { key: String(handover.seq), seq: handover.seq, how: handover.kind, from: handover.from, at: handover.at, rejection: handover.rejected, parent: sender, children: [] };

    if (handover.target.kind === 'group') {
      const { roster } = handover.target.roster;
      const group: Node = { ...event, account: '', group: { id: roster.groupId, name: roster.name, version: roster.version }, through: null };
      sender.children.push(group);
      if (handover.rejected) continue;
      const members = [...handover.recipients].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
      for (const member of members) {
        const node: Node = { ...event, key: `${handover.seq}.${member}`, account: member, how: 'member', group: null, through: roster.name, parent: group, children: [] };
        group.children.push(node);
        nodes.set(member, node);
      }
      continue;
    }

    if (handover.recipients.length !== 1) continue;
    const node: Node = { ...event, account: handover.recipients[0], group: null, through: null };
    sender.children.push(node);
    if (!handover.rejected) nodes.set(node.account, node);
  }
  return { root, nodes };
}

/**
 * The rows of the tree, from the top down: a node, then everything under it, then its next sibling.
 * The members of a group are shown on a completed task, and when one of them has handed the task on,
 * so that no account that has the task is hidden. `toggled` holds the positions of the group
 * hand-overs whose row the user pressed, which turns that around.
 */
export function chainRows(task: TaskView, nameOf: (accountId: string) => string, toggled: ReadonlySet<number> = new Set()): ChainRow[] {
  // The marked accounts: the one that completed the task, or else every account that has it now.
  const marked = new Set(task.completion ? [task.completion.by] : task.holders);
  const done = task.completion !== null;

  /** Whether the rows under this node are shown. Only a group can hide them. */
  const open = (node: Node): boolean =>
    node.group === null || (done || node.children.some((member) => member.children.length > 0)) !== toggled.has(node.seq);
  /** Whether a marked account is this node or anywhere under it. */
  const holds = (node: Node): boolean => node.rejection === null && (marked.has(node.account) || node.children.some(holds));

  const modeOf = (node: Node): NodeMode => {
    if (node.rejection) return 'rejected';
    const mark = done ? 'done' : 'current';
    if (node.group) {
      // A group whose members are hidden carries the mark of everything under it. With its members shown,
      // it is marked while one of them has the task, and the member who completed the task carries that mark itself.
      if (!open(node)) return holds(node) ? mark : 'plain';
      return !done && node.children.some((member) => marked.has(member.account)) ? 'current' : 'plain';
    }
    // The row of a member says that the group has the task. Only a completion is the member's own.
    if (node.how === 'member') return done && marked.has(node.account) ? 'done' : 'plain';
    return marked.has(node.account) ? mark : 'plain';
  };
  const shown = (node: Node): Node[] => (open(node) ? node.children : []);
  /** Whether the lines to this node are part of a route: its row, or one shown under it, is marked. */
  const leads = (node: Node): boolean => {
    const mode = modeOf(node);
    return mode === 'current' || mode === 'done' || shown(node).some(leads);
  };
  const role = (route: boolean): LineRole => (route ? 'route' : 'side');

  const rows: ChainRow[] = [];
  /**
   * `place` says where the node stands among the children of its parent: its index, how many they
   * are, and `last`, the index of the last one that leads to a marked node. The line of the parent
   * is part of a route down to that child. `passing` holds the lines of the ancestors that cross
   * this row on their way to a later sibling.
   */
  const walk = (node: Node, depth: number, passing: Segment[], place?: { index: number; count: number; last: number }) => {
    const { children: _children, parent: _parent, group, ...event } = node;
    const children = shown(node);
    const segments = [...passing];
    let below = passing;
    if (place) {
      const left = lineLeft(depth - 1);
      // The elbow: down the line of the parent to the centre of the node, then across to the node.
      segments.push({ left, top: 0, width: LINE, height: NODE_CENTRE + LINE / 2, role: role(place.last >= place.index) });
      // A member stands beside the line of its group, with no piece across: it is not a hand-over of its own.
      if (node.how !== 'member') {
        segments.push({ left, top: NODE_CENTRE - LINE / 2, width: depth * INDENT - left, height: LINE, role: node.rejection ? 'rejected' : role(leads(node)) });
      }
      if (place.index < place.count - 1) {
        // The line of the parent goes on to the next sibling, through this row and through every row under this node.
        const onward: Segment = { left, top: NODE_CENTRE, width: LINE, height: null, role: role(place.last > place.index) };
        segments.push(onward);
        below = [...passing, { ...onward, top: 0 }];
      }
    }
    const last = children.map(leads).lastIndexOf(true);
    // The stub that goes down from the node to its children.
    if (children.length > 0) segments.push({ left: lineLeft(depth), top: NODE_CENTRE + NODE / 2, width: LINE, height: null, role: role(last >= 0) });
    segments.sort((a, b) => PAINT_ORDER[a.role] - PAINT_ORDER[b.role]);

    rows.push({ ...event, depth, mode: modeOf(node), group: group && { ...group, open: node.rejection === null && open(node) }, segments });
    children.forEach((child, index) => walk(child, depth + 1, below, { index, count: children.length, last }));
  };
  walk(treeOf(task, nameOf).root, 0, []);
  return rows;
}

/**
 * The items of the strip: the route from the creator to the account that received the task last,
 * or to the account that completed it. A group on the route is one node, which stands for its members too.
 * A rejected hand-over is not on the strip.
 */
export function chainStrip(task: TaskView): StripItem[] {
  // The strip draws no member, so their order does not matter here.
  const { nodes } = treeOf(task, (accountId) => accountId);
  // The participants are in the order in which they received the task.
  const end = task.completion?.by ?? task.participants[task.participants.length - 1];
  const route: Node[] = [];
  for (let node = nodes.get(end) ?? null; node; node = node.parent) {
    if (node.how !== 'member') route.unshift(node);
  }

  /** The nodes that the strip would draw after this one: for a group, what its members handed the task on to. */
  const next = (node: Node): Node[] => (node.group ? node.children.flatMap((member) => member.children) : node.children);
  /** How many nodes the branch that starts at this node has. A group counts as one. */
  const sizeOf = (node: Node): number => (node.rejection ? 0 : 1 + next(node).reduce((sum, child) => sum + sizeOf(child), 0));

  const items: StripItem[] = [];
  route.forEach((node, index) => {
    if (index > 0) items.push({ type: 'link' });
    const last = index === route.length - 1;
    const mode = !last ? 'plain' : task.completion ? 'done' : 'current';
    items.push(node.group ? { type: 'group', name: node.group.name, mode } : { type: 'node', account: node.account, mode });
    // The branches that leave the route at this node are counted, not drawn.
    const hidden = next(node).reduce((sum, child) => sum + (child === route[index + 1] ? 0 : sizeOf(child)), 0);
    if (hidden > 0) items.push({ type: 'link' }, { type: 'chip', count: hidden });
  });
  return items;
}

/**
 * Who has the task now, for a text. An account that received the task through a group is not named:
 * its group is, once, because the task is with the group.
 */
export function heldBy(task: TaskView): ({ type: 'account'; id: string } | { type: 'group'; name: string })[] {
  // For each account that received the task through a group: the hand-over that gave it the task.
  const through = new Map<string, { seq: number; name: string }>();
  for (const handover of task.handovers) {
    if (handover.rejected || handover.target.kind !== 'group') continue;
    for (const recipient of handover.recipients) through.set(recipient, { seq: handover.seq, name: handover.target.roster.roster.name });
  }
  const named = new Set<number>();
  const held: ReturnType<typeof heldBy> = [];
  for (const holder of task.holders) {
    const group = through.get(holder);
    if (!group) held.push({ type: 'account', id: holder });
    else if (!named.has(group.seq)) {
      named.add(group.seq);
      held.push({ type: 'group', name: group.name });
    }
  }
  return held;
}
