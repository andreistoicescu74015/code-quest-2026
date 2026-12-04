// The real-time hub: the open sockets of each account, and the signal that tells them to synchronize.

import type { SocketMessage } from '@cq/protocol';
import type { WebSocket } from '@fastify/websocket';

export class Hub {
  private sockets = new Map<string, Set<WebSocket>>();

  add(accountId: string, socket: WebSocket): void {
    const open = this.sockets.get(accountId) ?? new Set<WebSocket>();
    this.sockets.set(accountId, open.add(socket));
  }

  remove(accountId: string, socket: WebSocket): void {
    const open = this.sockets.get(accountId);
    if (open?.delete(socket) && open.size === 0) this.sockets.delete(accountId);
  }

  /** Tells every open socket of these accounts that there is something new, up to this cursor. The message carries no task data. */
  signal(accountIds: string[], cursor: number): void {
    const message = JSON.stringify({ type: 'changed', cursor } satisfies SocketMessage);
    for (const id of accountIds) for (const socket of this.sockets.get(id) ?? []) socket.send(message);
  }
}
