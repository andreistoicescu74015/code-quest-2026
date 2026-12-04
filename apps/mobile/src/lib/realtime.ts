// The real-time channel: a WebSocket on which the server says that the account has something new.
// It carries no task data. The client answers a signal by synchronizing, so a missed signal loses nothing.

import { SocketMessage } from '@cq/protocol';
import { AppState } from 'react-native';

import { noteSessionExpired } from '@/lib/api';
import { socketUrl } from '@/lib/config';

/**
 * The close code of the server for a session that is over. Connecting again would get the same answer.
 * Every other close, also the one for a first message that came too late (4408), is followed by a new connection.
 */
const SESSION_OVER = 4401;
const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 15_000;

/** A message of the server, or null for anything else that arrives. */
function read(data: unknown): SocketMessage | null {
  try {
    const message = SocketMessage.safeParse(JSON.parse(String(data)));
    return message.success ? message.data : null;
  } catch {
    return null;
  }
}

/**
 * Opens the channel and keeps it open: after a lost connection it connects again after 1 second,
 * then after twice as long following each failure, up to 15 seconds.
 * `onSignal` is called whenever the account may have something new to synchronize, and `onLive`
 * whenever the channel starts or stops being connected. Returns the function that closes the channel for good.
 */
export function openChannel(token: string, onSignal: () => void, onLive: (live: boolean) => void): () => void {
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wait = FIRST_WAIT_MS;
  let sessionOver = false;

  /** Lets go of the socket and of the wait for the next one, without hearing from either again. */
  const drop = () => {
    clearTimeout(timer);
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.close();
    socket = null;
  };

  const connect = () => {
    drop();
    const current = new WebSocket(socketUrl());
    socket = current;
    // A browser cannot add a header to this request, so the token travels as the first message.
    current.onopen = () => current.send(JSON.stringify({ type: 'auth', token }));
    current.onmessage = (event) => {
      const message = read(event.data);
      if (!message) return;
      if (message.type === 'ready') {
        onLive(true);
        wait = FIRST_WAIT_MS;
      }
      // A client synchronizes when it connects, because it may have missed signals, and when the server says something changed.
      onSignal();
    };
    current.onclose = (event) => {
      onLive(false);
      if (event.code === SESSION_OVER) {
        sessionOver = true;
        // The server closed the channel because it no longer knows the session. The device ends it, so the user lands on the login screen.
        noteSessionExpired();
        return;
      }
      timer = setTimeout(connect, wait);
      wait = Math.min(wait * 2, LONGEST_WAIT_MS);
    };
  };

  // While the application is in the background the system can close the socket, and a signal can be missed.
  const foreground = AppState.addEventListener('change', (state) => {
    if (state !== 'active') return;
    onSignal();
    if (!sessionOver && socket?.readyState !== WebSocket.OPEN) connect();
  });

  connect();

  return () => {
    foreground.remove();
    drop();
  };
}
