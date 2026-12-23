// SPDX-License-Identifier: AGPL-3.0-only
// The WidgetHost on top of the core's local API (#22): /api/ws for the live stream,
// GET /api/sources for source metadata, POST /api/actions/:platform/:action for actions.
import type {
  AlertState,
  ChatMessage,
  Delivery,
  Goal,
  Message,
  MessageDeletion,
  PollState,
  SourceState,
  Store,
  StreamEvent,
  ViewerStats,
  WidgetHost,
} from "@hypedesk/widget-sdk";
import { CoreError, sendJson } from "./messages.ts";

/** A store with nothing in it, for contexts used outside the dashboard. */
export const noStore: Store<undefined> = { get: () => undefined, subscribe: () => () => {} };

const RETRY_MS = 2000;
// Per kind: more than one replay (1000 messages, 5000 events), so a replayed item is always remembered.
const SEEN_MAX = 20_000;
// The core's own replay bounds (#153): what a widget mounted later gets of the session.
const HISTORY_MAX = { messages: 1000, events: 5000 };

function store<T>(value: T): Store<T> & { set(next: T): void } {
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(next) {
      value = next;
      for (const cb of listeners) cb();
    },
  };
}

function stream<T, M extends unknown[] = []>() {
  const listeners = new Set<(v: T, ...m: M) => void>();
  return {
    on: (cb: (v: T, ...m: M) => void) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    emit: (v: T, ...m: M) => {
      for (const cb of listeners) cb(v, ...m);
    },
  };
}

/** What the core knows of each channel (#60), as `GET /api/stream-info` answers it. */
export interface StreamInfoState {
  platforms: Record<string, { category?: string; title?: string } | undefined>;
}

export type CoreChange = { what: "theme" } | { what: "layouts"; id: string };

export interface CoreHost extends WidgetHost {
  /** Whether the WebSocket to the core is open. */
  connected: Store<boolean>;
  /** The core's alert queue (#59); undefined until the first `alerts` frame. */
  alerts: Store<AlertState | undefined>;
  /** The core's goals (#310); undefined until the first `goals` frame. */
  goals: Store<readonly Goal[] | undefined>;
  /** The active poll and prediction (#61); undefined until the first `polls` frame. */
  polls: Store<PollState | undefined>;
  /** Titles and categories (#517); undefined until the first `streamInfo` frame. */
  streamInfo: Store<StreamInfoState | undefined>;
  /** The core changed the active theme or a layout (`id`), e.g. from another client (#262). */
  onChanged(cb: (change: CoreChange) => void): () => void;
  close(): void;
}

export interface CoreHostOptions {
  /** The core's origin, e.g. `http://127.0.0.1:4848`; the dashboard's own origin when served by it. */
  base: string;
  fetch?: typeof fetch;
  WebSocket?: typeof WebSocket;
}

export function createCoreHost({
  base,
  fetch: http = fetch,
  WebSocket: Socket = WebSocket,
}: CoreHostOptions): CoreHost {
  const messages = stream<ChatMessage, [Delivery]>();
  const events = stream<StreamEvent, [Delivery]>();
  const deletions = stream<MessageDeletion>();
  const changes = stream<CoreChange>();
  const stats = store<readonly ViewerStats[]>([]);
  const sources = store<readonly SourceState[]>([]);
  const connected = store(false);
  const alerts = store<AlertState | undefined>(undefined);
  const goals = store<readonly Goal[] | undefined>(undefined);
  const polls = store<PollState | undefined>(undefined);
  const streamInfo = store<StreamInfoState | undefined>(undefined);
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const listSources = async () => {
    try {
      const res = await http(`${base}/api/sources`);
      if (res.ok) sources.set(await res.json());
    } catch {
      // The socket's close handler retries.
    }
  };

  // The core replays the session on every (re)connect (#153): deliver each item once.
  // One set per kind (#517): a busy chat must not push the events out, or a reconnect counts them again.
  const seenMessages = new Set<string>();
  const seenEvents = new Set<string>();
  const firstSight = (seen: Set<string>, key: string) => {
    if (seen.has(key)) return false;
    seen.add(key);
    if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value as string);
    return true;
  };

  // The session so far, for listeners that subscribe after it arrived (#194): the core replays
  // as soon as the socket opens, usually before the widgets mount.
  const history = {
    messages: new Map<string, ChatMessage>(),
    events: new Map<string, StreamEvent>(),
  };
  const remember = <T>(log: Map<string, T>, key: string, v: T, max: number) => {
    log.set(key, v);
    if (log.size > max) log.delete(log.keys().next().value as string);
  };
  const withHistory =
    <T>(log: Map<string, T>, on: (cb: (v: T, d: Delivery) => void) => () => void) =>
    (cb: (v: T, d: Delivery) => void) => {
      for (const v of log.values()) cb(v, { replay: true });
      return on(cb);
    };

  const onFrame = ({ type, data, replay }: { type: string; data: never; replay?: true }) => {
    const d = { replay: replay === true };
    if (type === "message") {
      const m = data as ChatMessage;
      const key = `m|${m.id}`;
      if (firstSight(seenMessages, key)) {
        messages.emit(m, d);
        remember(history.messages, key, m, HISTORY_MAX.messages);
      }
      // Deleted while this client was away.
      else if (m.deleted) {
        if (history.messages.has(key)) history.messages.set(key, m);
        const { id: messageId, platform, sourceId, timestamp } = m;
        deletions.emit({ scope: "message", messageId, platform, sourceId, timestamp });
      }
    } else if (type === "event") {
      const e = data as StreamEvent;
      const key = `e|${e.platform}|${e.id}`;
      if (firstSight(seenEvents, key)) {
        events.emit(e, d);
        remember(history.events, key, e, HISTORY_MAX.events);
      }
    } else if (type === "delete") {
      const { deletion, affected = [] } = data as {
        deletion: MessageDeletion;
        affected?: ChatMessage[];
      };
      for (const m of affected)
        if (history.messages.has(`m|${m.id}`)) history.messages.set(`m|${m.id}`, m);
      deletions.emit(deletion);
    } else if (type === "alerts") {
      alerts.set(data);
    } else if (type === "goals") {
      goals.set(data);
    } else if (type === "polls") {
      polls.set(data);
    } else if (type === "streamInfo") {
      streamInfo.set(data);
    } else if (type === "changed") {
      changes.emit(data);
    } else if (type === "stats") {
      const s = data as ViewerStats;
      const list = stats.get();
      const i = list.findIndex((x) => x.platform === s.platform);
      stats.set(i < 0 ? [...list, s] : list.with(i, s));
    } else if (type === "status") {
      // Carries the current status, detail, unsupported reasons, account and capabilities.
      const { sourceId, ...state } = data as Pick<
        SourceState,
        "status" | "detail" | "unsupported" | "account"
      > &
        Partial<Pick<SourceState, "capabilities">> & { sourceId: string };
      const list = sources.get();
      const i = list.findIndex((x) => x.id === sourceId);
      if (i < 0) return void listSources();
      const { id, platform, kind, capabilities } = list[i] as SourceState;
      sources.set(list.with(i, { id, platform, kind, capabilities, ...state }));
    }
  };

  const open = () => {
    const ws = new Socket(`${base.replace(/^http/, "ws")}/api/ws`);
    socket = ws;
    ws.onopen = () => {
      connected.set(true);
      listSources();
    };
    ws.onmessage = (e) => {
      try {
        onFrame(JSON.parse(e.data));
      } catch {
        // Ignore malformed frames.
      }
    };
    ws.onclose = () => {
      connected.set(false);
      if (!closed) retry = setTimeout(open, RETRY_MS);
    };
  };
  open();

  const post = (path: string, body: object) =>
    sendJson<void>(`${base}/api/${path}`, "POST", body, { fetch: http });

  return {
    onMessage: withHistory(history.messages, messages.on),
    onEvent: withHistory(history.events, events.on),
    onDelete: deletions.on,
    stats,
    sources,
    connected,
    alerts,
    goals,
    polls,
    streamInfo,
    onChanged: changes.on,
    actions: {
      sendMessage: ({ platform, ...body }) => post(`actions/${platform}/send`, body),
      deleteMessage: (id) =>
        post(`actions/${id.slice(0, id.indexOf(":"))}/delete`, { messageId: id }),
      timeout: ({ platform, ...body }) => post(`actions/${platform}/timeout`, body),
      ban: ({ platform, ...body }) => post(`actions/${platform}/ban`, body),
      // Rejects when any platform refused; the Stream info widget (#60) shows each one instead.
      updateStreamInfo: async (body) => {
        const { results } = await sendJson<{ results: { ok: boolean; error?: Message }[] }>(
          `${base}/api/stream-info/apply`,
          "POST",
          body,
          { fetch: http },
        );
        const failed = results.find((r) => !r.ok);
        if (failed) throw new CoreError(failed.error?.code ?? "unsupported", failed.error?.params);
      },
      reconnect: (id) => post(`sources/${encodeURIComponent(id)}/reconnect`, {}),
    },
    close() {
      closed = true;
      clearTimeout(retry);
      socket?.close();
    },
  };
}
