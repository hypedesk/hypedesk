// SPDX-License-Identifier: AGPL-3.0-only
// Closing a WebSocket listener for good (#518). `server.close()` waits for every socket, and
// `closeAllConnections()` skips upgraded ones (and does nothing under Bun), so a dock left open,
// or a client that never answers the close frame, kept the core alive.
// Going away: the core comes back, so the widget runtime and the dashboard reconnect (#396).
const GOING_AWAY = 1001;
const GRACE_MS = 1000;

export interface ClosableSockets {
  clients: Iterable<{ close(code?: number): void; terminate(): void }>;
}

/** Sends close 1001 to every client and terminates the ones still open after a short grace. */
export function closeClients({ clients }: ClosableSockets, graceMs = GRACE_MS): void {
  for (const ws of [...clients]) {
    ws.close(GOING_AWAY);
    setTimeout(() => ws.terminate(), graceMs).unref();
  }
}
