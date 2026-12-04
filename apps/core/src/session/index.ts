// SPDX-License-Identifier: AGPL-3.0-only
// Current session (#153): what the bus emitted since the session started, kept in memory so a
// WebSocket client that connects mid-stream gets the same chat, feed and leaderboard.
import type { ChatMessage, Platform, StreamEvent, ViewerStats } from "@hypedesk/shared";
import type { Bus } from "../bus/index.ts";

export interface SessionOptions {
  now?: () => number;
  maxMessages?: number;
  maxEvents?: number;
  /** Items older than this are not replayed. */
  maxAgeMs?: number;
}

export type SessionFrame =
  | { type: "stats"; data: ViewerStats }
  | { type: "message"; data: ChatMessage }
  | { type: "event"; data: StreamEvent };

export interface Session {
  /** Replay of the session: latest stats per platform, then messages, then events. */
  frames(): SessionFrame[];
  close(): void;
}

// Raw payloads stay out of memory and out of the replay, debug mode or not.
const noRaw = <T extends { raw?: unknown }>({ raw: _, ...rest }: T) => rest as T;

function keep<T>(map: Map<string, T>, key: string, value: T, max: number) {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value as string);
}

export function createSession(
  bus: Pick<Bus, "onMessage" | "onEvent" | "onStats" | "onDelete">,
  {
    now = Date.now,
    maxMessages = 1000,
    maxEvents = 5000,
    maxAgeMs = 12 * 3_600_000,
  }: SessionOptions = {},
): Session {
  // Earliest `startedAt` ever seen, or the core start if earlier.
  let start = now();
  const stats = new Map<Platform, ViewerStats>();
  const messages = new Map<string, ChatMessage>();
  const events = new Map<string, StreamEvent>();
  const offs = [
    bus.onMessage((m) => keep(messages, m.id, noRaw(m), maxMessages)),
    bus.onEvent((e) => keep(events, `${e.platform}|${e.id}`, noRaw(e), maxEvents)),
    bus.onStats((s) => {
      stats.set(s.platform, s);
      if (s.startedAt !== undefined) start = Math.min(start, s.startedAt);
    }),
    bus.onDelete((_d, affected) => {
      // Same key keeps the arrival order.
      for (const m of affected) if (messages.has(m.id)) messages.set(m.id, noRaw(m));
    }),
  ];

  return {
    frames() {
      const since = Math.max(start, now() - maxAgeMs);
      const recent = (x: { timestamp: number }) => x.timestamp >= since;
      return [
        ...[...stats.values()].map((data) => ({ type: "stats" as const, data })),
        ...[...messages.values()]
          .filter(recent)
          .map((data) => ({ type: "message" as const, data })),
        ...[...events.values()].filter(recent).map((data) => ({ type: "event" as const, data })),
      ];
    },
    close() {
      for (const off of offs) off();
    },
  };
}
