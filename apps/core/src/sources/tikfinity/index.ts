// SPDX-License-Identifier: AGPL-3.0-only
// UNOFFICIAL: TikFinity Desktop's local WebSocket, ws://127.0.0.1:21213 (no auth, loopback only; spikes #4, #94).
// Upstream page: https://tikfinity.zerody.one/tiktok/dapi (confirms the endpoint, documents no format or send API).
// Receive-only: TikFinity offers no third-party send endpoint (its chatbot is driven from Streamer.bot, and TikTok
// accepted but hid those messages in #94), and TikTok has no moderation API. TikTok rules: BRIEF §4.
import type {
  Capabilities,
  ChatMessage,
  ConnectionStatus,
  DataSource,
  Message,
  StreamEvent,
  Unsubscribe,
  ViewerStats,
} from "@hypedesk/shared";
import { withRaw } from "@hypedesk/shared";
import { MessageError } from "../../messages.ts";
import type { Capture } from "../capture.ts";
import { createReconnector, type Timers } from "../reconnect.ts";
import { createdAt, KNOWN_EVENTS, msgIdOf, normalize, SOURCE_ID, unverified } from "./normalize.ts";

type Socket = {
  close(): void;
  onopen: ((e: never) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number; reason: string }) => void) | null;
  onerror: ((e: never) => void) | null;
};

export interface TikfinityOptions {
  url?: string;
  /** Attach upstream payloads to emitted items (docs/fixtures.md). */
  debug?: boolean;
  /** Keeps unmapped or incomplete event payloads for new fixtures (#206). */
  capture?: Capture;
  WebSocket?: new (url: string) => Socket;
  timers?: Timers;
  /** One like entry per user per window (BRIEF §4: 30 s). */
  likeWindowMs?: number;
}

// Events created this long before the socket opened are TikTok's initial replay (spike #4), not new.
// The slack covers the PC↔TikTok clock skew (~0.75 s measured, #94).
const REPLAY_SLACK_MS = 3000;
// ponytail: dedupe window by count, not time; enough for a reconnect overlap at ~180 viewers.
const SEEN_MAX = 5000;

// TikFinity has no send API, and TikTok hid the messages its chatbot sent in testing (spike #94).
const NO_SEND: Message = { code: "tikfinity.noSend" };
const NO_MOD: Message = { code: "tiktok.noModeration" };
const NOT_YET: Message = { code: "source.notYet", params: { service: "TikFinity" } };
const UNSUPPORTED: Partial<Record<keyof Capabilities, Message>> = {
  sendMessage: NO_SEND,
  replyMessage: NO_SEND,
  deleteMessage: NO_MOD,
  timeout: NO_MOD,
  ban: NO_MOD,
  updateStreamInfo: NOT_YET,
  polls: NOT_YET,
};

const listeners = <T>() => {
  const set = new Set<(v: T) => void>();
  return {
    emit: (v: T) => {
      for (const cb of set) cb(v);
    },
    on: (cb: (v: T) => void): Unsubscribe => {
      set.add(cb);
      return () => set.delete(cb);
    },
  };
};

export function createTikfinitySource(opts: TikfinityOptions = {}): DataSource {
  const url = opts.url ?? "ws://127.0.0.1:21213/";
  const WS = opts.WebSocket ?? (globalThis.WebSocket as unknown as new (url: string) => Socket);
  const timers = opts.timers ?? {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  };
  const likeWindowMs = opts.likeWindowMs ?? 30_000;
  const debug = opts.debug ?? false;

  const out = {
    message: listeners<ChatMessage>(),
    event: listeners<StreamEvent>(),
    stats: listeners<ViewerStats>(),
  };

  let openedAt = 0;
  const seen = new Set<string>();
  let viewers = 0;
  let startedAt: number | undefined;
  const likes = new Map<string, { event: StreamEvent; timer: unknown }>();

  const stats = (now: number) =>
    out.stats.emit({
      platform: "tiktok",
      viewers,
      updatedAt: now,
      ...(startedAt ? { startedAt } : {}),
    });

  /** A source that is down reports no viewers and no uptime, instead of its last values (#512). */
  const offline = () => {
    if (!viewers && startedAt === undefined) return;
    viewers = 0;
    startedAt = undefined;
    stats(Date.now());
  };

  const flushLikes = (userId?: string) => {
    for (const [id, l] of likes) {
      if (userId !== undefined && id !== userId) continue;
      timers.clearTimeout(l.timer);
      likes.delete(id);
      out.event.emit(l.event);
    }
  };

  const like = (e: StreamEvent) => {
    const key = e.user?.id ?? "";
    const pending = likes.get(key);
    if (pending) {
      pending.event.amount = (pending.event.amount ?? 0) + (e.amount ?? 0);
      return;
    }
    likes.set(key, { event: e, timer: timers.setTimeout(() => flushLikes(key), likeWindowMs) });
  };

  const onFrame = (raw: unknown) => {
    let frame: { event?: string; data?: { isLive?: unknown } };
    try {
      frame = JSON.parse(String(raw));
    } catch {
      return;
    }
    // Before any filtering (#264): replays and duplicates are part of what a session shows.
    opts.capture?.record?.(SOURCE_ID, frame);
    const now = Date.now();
    if (frame?.event === "liveStatusChange") {
      startedAt = frame.data?.isLive ? (startedAt ?? now) : undefined;
      if (!startedAt) viewers = 0;
      return stats(now);
    }
    const created = createdAt(frame);
    if (created !== undefined && created < openedAt - REPLAY_SLACK_MS) return;
    const id = msgIdOf(frame);
    if (id !== undefined) {
      if (seen.has(id)) return;
      seen.add(id);
      if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value as string);
    }
    const items = normalize(frame, now);
    if (typeof frame?.event === "string") {
      // Unverified shapes are captured like unmapped ones, under their own key (#263).
      const key = unverified(frame);
      opts.capture?.(
        SOURCE_ID,
        key ?? frame.event,
        frame,
        !key && KNOWN_EVENTS.has(frame.event) ? items : undefined,
      );
    }
    for (const item of items) {
      const x = withRaw(debug, item, frame);
      if ("viewers" in x) {
        viewers = x.viewers;
        stats(now);
      } else if ("fragments" in x) out.message.emit(x);
      else if (x.type === "like") like(x);
      else out.event.emit(x);
    }
  };

  async function open(onClose: (reason?: string) => void) {
    const sock = new WS(url);
    let live = false;
    await new Promise<void>((resolve, reject) => {
      sock.onopen = () => resolve();
      sock.onerror = () => reject(new MessageError("tikfinity.unreachable", { url }));
      sock.onclose = (e) => {
        reject(new MessageError("source.closed", { service: "TikFinity", code: e.code }));
        if (live) {
          live = false;
          offline();
          onClose(e.reason || `code ${e.code}`);
        }
      };
    });
    live = true;
    openedAt = Date.now();
    sock.onmessage = (e) => onFrame(e.data);
    return () => {
      live = false;
      offline();
      sock.close();
    };
  }

  const reconnector = createReconnector({ open, timers });

  return {
    id: SOURCE_ID,
    platform: "tiktok",
    kind: "tikfinity",
    capabilities: {
      readChat: true,
      readEvents: true,
      viewerCount: true,
      sendMessage: false,
      replyMessage: false,
      deleteMessage: false,
      timeout: false,
      ban: false,
      updateStreamInfo: false,
      polls: false,
    },
    unsupported: UNSUPPORTED,
    connect: () => reconnector.connect(),
    async disconnect() {
      await reconnector.disconnect();
      flushLikes();
    },
    onStatus: (cb: (s: ConnectionStatus, detail?: Message) => void) => reconnector.onStatus(cb),
    onMessage: out.message.on,
    onEvent: out.event.on,
    onStats: out.stats.on,
  };
}
