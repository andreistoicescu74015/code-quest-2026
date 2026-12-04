// The chain of a task as a drawing: who gave the task to whom, as the rows of a tree for the task
// screen and as a strip of nodes for the card of the list. This file decides where things stand
// and what they mean. The components give them colours and words.

import type { Rejection, TaskView } from '@cq/protocol';

/** How far a row of the tree moves to the right for each level of depth. */
export const INDENT = 20;
/** The width and the height of a node. */
export const NODE = 24;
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

/** One row of the tree: an account, and the event that put it in the chain. */
export type ChainRow = {
  /** The position of that event in the task. It tells the rows apart: an account has more than one when a hand-over to it was rejected. */
  seq: number;
  depth: number;
  account: string;
  /** How the account got the task. A rejected hand-over keeps what it would have been. */
  how: 'creation' | 'assignment' | 'delegation';
  /** The account that handed the task over. Null for the creator. */
  from: string | null;
  at: number;
  mode: NodeMode;
  /** Why the hand-over was rejected, or null. */
  rejection: Rejection | null;
  segments: Segment[];
};

/** What the strip shows, from left to right. A chip counts the accounts of the branches that leave the route after a node. */
export type StripItem = { type: 'node'; account: string; mode: NodeMode } | { type: 'link' } | { type: 'chip'; count: number };

type Node = Pick<ChainRow, 'seq' | 'account' | 'how' | 'from' | 'at' | 'rejection'> & { children: Node[] };

/** A later piece is painted over an earlier one. The route comes last, so that no other line cuts it where they meet. */
const PAINT_ORDER: Record<LineRole, number> = { rejected: 0, side: 1, route: 2 };

/** The left edge of the line that goes down from the centre of a node at this depth. */
const lineLeft = (depth: number): number => depth * INDENT + (NODE - LINE) / 2;

/**
 * The tree of a task. Every participant is a node under the account that gave it the task.
 * A rejected hand-over with one recipient is a leaf under its sender. One whose sender does not
 * take part in the task, or that gave the key to no account or to several, is not in the tree.
 */
function treeOf(task: TaskView): { root: Node; nodes: Map<string, Node> } {
  const root: Node = { seq: 0, account: task.creator, how: 'creation', from: null, at: task.createdAt, rejection: null, children: [] };
  const nodes = new Map([[task.creator, root]]);
  // The hand-overs are in the order of their positions, so the children of a node are too.
  for (const handover of task.handovers) {
    const sender = nodes.get(handover.from);
    if (!sender || handover.recipients.length !== 1) continue;
    const node: Node = { seq: handover.seq, account: handover.recipients[0], how: handover.kind, from: handover.from, at: handover.at, rejection: handover.rejected, children: [] };
    sender.children.push(node);
    if (!handover.rejected) nodes.set(node.account, node);
  }
  return { root, nodes };
}

/** The rows of the tree, from the top down: a node, then everything under it, then its next sibling. */
export function chainRows(task: TaskView): ChainRow[] {
  // The marked nodes: the account that completed the task, or else every account that has it now.
  const marked = new Set(task.completion ? [task.completion.by] : task.holders);
  /** Whether the lines to this node are part of a route: the node, or one under it, is marked. */
  const leads = (node: Node): boolean => (node.rejection === null && marked.has(node.account)) || node.children.some(leads);
  const role = (route: boolean): LineRole => (route ? 'route' : 'side');

  const rows: ChainRow[] = [];
  /**
   * `place` says where the node stands among the children of its parent: its index, how many they
   * are, and `last`, the index of the last one that leads to a marked node. The line of the parent
   * is part of a route down to that child. `passing` holds the lines of the ancestors that cross
   * this row on their way to a later sibling.
   */
  const walk = (node: Node, depth: number, passing: Segment[], place?: { index: number; count: number; last: number }) => {
    const { children, ...event } = node;
    const segments = [...passing];
    let below = passing;
    if (place) {
      const left = lineLeft(depth - 1);
      // The elbow: down the line of the parent to the centre of the node, then across to the node.
      segments.push({ left, top: 0, width: LINE, height: NODE_CENTRE + LINE / 2, role: role(place.last >= place.index) });
      segments.push({ left, top: NODE_CENTRE - LINE / 2, width: depth * INDENT - left, height: LINE, role: node.rejection ? 'rejected' : role(leads(node)) });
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

    const mode = node.rejection ? 'rejected' : !marked.has(node.account) ? 'plain' : task.completion ? 'done' : 'current';
    rows.push({ ...event, depth, mode, segments });
    children.forEach((child, index) => walk(child, depth + 1, below, { index, count: children.length, last }));
  };
  walk(treeOf(task).root, 0, []);
  return rows;
}

/**
 * The items of the strip: the route from the creator to the account that received the task last,
 * or to the account that completed it. A rejected hand-over is not on the strip.
 */
export function chainStrip(task: TaskView): StripItem[] {
  const { nodes } = treeOf(task);
  // The participants are in the order in which they received the task.
  const end = task.completion?.by ?? task.participants[task.participants.length - 1];
  const route: Node[] = [];
  for (let node = nodes.get(end); node; node = node.from === null ? undefined : nodes.get(node.from)) route.unshift(node);

  /** How many accounts received the task in the branch that starts at this node. */
  const sizeOf = (node: Node): number => (node.rejection ? 0 : 1 + node.children.reduce((sum, child) => sum + sizeOf(child), 0));

  const items: StripItem[] = [];
  route.forEach((node, index) => {
    if (index > 0) items.push({ type: 'link' });
    const last = index === route.length - 1;
    items.push({ type: 'node', account: node.account, mode: !last ? 'plain' : task.completion ? 'done' : 'current' });
    // The branches that leave the route at this node are counted, not drawn.
    const hidden = node.children.reduce((sum, child) => sum + (child === route[index + 1] ? 0 : sizeOf(child)), 0);
    if (hidden > 0) items.push({ type: 'link' }, { type: 'chip', count: hidden });
  });
  return items;
}
