// SPDX-License-Identifier: AGPL-3.0-only
// The WidgetHost on top of the core's local API (#22): /api/ws for the live stream,
// GET /api/sources for source metadata, POST /api/actions/:platform/:action for actions.
import type {
  ChatMessage,
  Delivery,
  MessageDeletion,
  SourceState,
  Store,
  StreamEvent,
  ViewerStats,
  WidgetHost,
} from "@hypedesk/widget-sdk";
import { coreError } from "./messages.ts";

const RETRY_MS = 2000;
// More than one replay (1000 messages + 5000 events), so a replayed item is always remembered.
const SEEN_MAX = 20_000;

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

export interface CoreHost extends WidgetHost {
  /** Whether the WebSocket to the core is open. */
  connected: Store<boolean>;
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
  const stats = store<readonly ViewerStats[]>([]);
  const sources = store<readonly SourceState[]>([]);
  const connected = store(false);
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
  const seen = new Set<string>();
  const firstSight = (key: string) => {
    if (seen.has(key)) return false;
    seen.add(key);
    if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value as string);
    return true;
  };

  const onFrame = ({ type, data, replay }: { type: string; data: never; replay?: true }) => {
    const d = { replay: replay === true };
    if (type === "message") {
      const m = data as ChatMessage;
      if (firstSight(`m|${m.id}`)) messages.emit(m, d);
      // Deleted while this client was away.
      else if (m.deleted) {
        const { id: messageId, platform, sourceId, timestamp } = m;
        deletions.emit({ scope: "message", messageId, platform, sourceId, timestamp });
      }
    } else if (type === "event") {
      const e = data as StreamEvent;
      if (firstSight(`e|${e.platform}|${e.id}`)) events.emit(e, d);
    } else if (type === "delete") deletions.emit((data as { deletion: MessageDeletion }).deletion);
    else if (type === "stats") {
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

  const post = async (path: string, body: object) => {
    const res = await http(`${base}/api/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await coreError(res);
  };

  return {
    onMessage: messages.on,
    onEvent: events.on,
    onDelete: deletions.on,
    stats,
    sources,
    connected,
    actions: {
      sendMessage: ({ platform, ...body }) => post(`actions/${platform}/send`, body),
      deleteMessage: (id) =>
        post(`actions/${id.slice(0, id.indexOf(":"))}/delete`, { messageId: id }),
      timeout: ({ platform, ...body }) => post(`actions/${platform}/timeout`, body),
      ban: ({ platform, ...body }) => post(`actions/${platform}/ban`, body),
      // ponytail: no core endpoint yet; lands with the Stream info widget (#60).
      updateStreamInfo: async () => {
        throw new Error("unsupported");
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
