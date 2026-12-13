// SPDX-License-Identifier: MIT
// The script every overlay widget page loads (BRIEF §6, #309): it reads the instance's read-only
// socket on the widget origin, dispatches the conventional window events and exposes `HypeDesk`.
// Browser globals come in through `RuntimeEnv`, so it runs in tests against a fake socket.
import type { FieldData } from "./fields.ts";
import type { ChatMessage, StreamEvent } from "./generated/events.ts";
import { type ListenerEvent, toListeners } from "./listeners.ts";
import {
  type Channel,
  CLOSE_GONE,
  type Currency,
  type InstanceInfo,
  RUNTIME_PATHS,
  type ServerFrame,
  STORE_KEY,
} from "./protocol.ts";
import { createSessionData, type SessionData } from "./session.ts";

/** `onWidgetLoad` detail. */
export interface WidgetLoadDetail {
  fieldData: FieldData;
  channel: Channel;
  session: SessionData;
  /** The last events of the session, newest first. */
  recents: StreamEvent[];
  /** The last chat messages of the session (deleted ones left out), oldest first. */
  messages: ChatMessage[];
  currency: Currency;
  /** This copy of the widget (there are no canvases: each instance has its own URL, #313). */
  instance: InstanceInfo;
}
export interface SessionUpdateDetail {
  session: SessionData;
}
export interface OverlayStatus {
  /** The socket is open and the widget has its data. */
  connected: boolean;
  instance?: InstanceInfo;
}

/** The `HypeDesk` global. */
export interface HypeDeskApi {
  store: {
    /** A value of the per-user key-value store; undefined when unset. */
    get(key: string): Promise<unknown>;
    /** Saves a JSON value (≤ 64 KB); every widget gets `kvstore:update`. */
    set(key: string, value: unknown): Promise<void>;
  };
  /** Releases this instance's hold on the current alert before `widgetDuration` ends. */
  resumeQueue(): Promise<void>;
  /** Escapes HTML and drops control characters, for authors that must build markup. */
  sanitize(text: string): string;
  getOverlayStatus(): OverlayStatus;
}

interface SocketLike {
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
  onerror: (() => void) | null;
  close(): void;
}
export interface RuntimeEnv {
  /** Where the events are dispatched (`window`). */
  window: EventTarget;
  location: { protocol: string; host: string; pathname: string; search?: string; reload(): void };
  /** The page's `#hypedesk-init` JSON. */
  init?: { instance?: InstanceInfo };
  WebSocket: new (url: string) => SocketLike;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
}

const BACKOFF_MIN = 500;
const BACKOFF_MAX = 10_000;
const JSON_HEADERS = { "content-type": "application/json" };

export function createRuntime(env: RuntimeEnv): HypeDeskApi {
  const id =
    env.init?.instance?.id ??
    decodeURIComponent(/^\/w\/([^/]+)/.exec(env.location.pathname)?.[1] ?? "");
  let instance = env.init?.instance;
  let fieldData: FieldData | undefined;
  let session = createSessionData();
  let ready = false;
  let loadedOnce = false;
  let play: number | undefined;
  let backoff = BACKOFF_MIN;
  // The overlay editor's preview session (#410): its socket gets no queue alerts and holds nothing.
  const preview = new URLSearchParams(env.location.search ?? "").get("preview");

  const emit = (type: string, detail: unknown) =>
    env.window.dispatchEvent(new CustomEvent(type, { detail }));
  const listen = (events: ListenerEvent[]) => {
    for (const e of events) emit("onEventReceived", e);
  };
  const sessionUpdate = () =>
    emit("onSessionUpdate", { session: session.data() } satisfies SessionUpdateDetail);

  function onFrame(f: ServerFrame) {
    // Before `load`, frames are replay: session data only.
    const live = ready && !f.replay;
    switch (f.type) {
      case "load": {
        const d = f.data;
        instance = d.instance;
        if (d.goals) session.goals(d.goals);
        if (d.streamInfo) session.streamInfo(d.streamInfo);
        const changed = JSON.stringify(d.fieldData) !== JSON.stringify(fieldData);
        fieldData = d.fieldData;
        ready = true;
        backoff = BACKOFF_MIN;
        if (!loadedOnce) {
          loadedOnce = true;
          return emit("onWidgetLoad", {
            fieldData: d.fieldData,
            channel: d.channel,
            session: session.data(),
            recents: session.recents(),
            messages: session.messages(),
            currency: d.currency,
            instance: d.instance,
          } satisfies WidgetLoadDetail);
        }
        if (changed) listen(toListeners({ type: "settings", data: { fieldData: d.fieldData } }));
        return sessionUpdate();
      }
      case "event":
        if (!session.event(f.data) || !live) return;
        listen(toListeners(f));
        return sessionUpdate();
      case "stats":
        session.stats(f.data);
        return live && sessionUpdate();
      case "goals":
      case "streamInfo":
        if (f.type === "goals") session.goals(f.data);
        else session.streamInfo(f.data);
        if (!live) return;
        listen(toListeners(f));
        return sessionUpdate();
      case "alert":
        if (!live) return;
        play = f.data.play;
        return listen(toListeners({ type: "alert", data: f.data.alert }));
      case "skip":
        if (!live || f.data.play !== play) return;
        play = undefined;
        return listen(toListeners({ type: "skip" }));
      case "settings":
        fieldData = f.data.fieldData;
        return live && listen(toListeners(f));
      case "message":
      case "delete":
        if (f.type === "message") session.message(f.data);
        else session.delete(f.data);
        return live && listen(toListeners(f));
      case "button":
      case "kvstore":
        return live && listen(toListeners(f));
      case "reload":
        return env.location.reload();
    }
  }

  function connect() {
    const scheme = env.location.protocol === "https:" ? "wss" : "ws";
    const query = preview === null ? "" : `?preview=${encodeURIComponent(preview)}`;
    const ws = new env.WebSocket(`${scheme}://${env.location.host}${RUNTIME_PATHS.ws(id)}${query}`);
    session = createSessionData();
    ready = false;
    ws.onmessage = (e) => {
      let f: unknown;
      try {
        f = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (f && typeof f === "object" && "type" in f) onFrame(f as ServerFrame);
    };
    ws.onclose = (e) => {
      ready = false;
      play = undefined;
      if (e.code === CLOSE_GONE) return;
      setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, BACKOFF_MAX);
    };
    ws.onerror = () => ws.close();
  }
  connect();

  const checked = (key: string) => {
    if (!STORE_KEY.test(key)) throw new Error(`Invalid store key: ${key}`);
    return RUNTIME_PATHS.store(id, key);
  };
  const ok = (res: Response) => {
    if (!res.ok) throw new Error(`HypeDesk store: HTTP ${res.status}`);
    return res;
  };

  return {
    store: {
      async get(key) {
        const res = await env.fetch(checked(key));
        if (res.status === 404) return undefined;
        return ok(res).json();
      },
      async set(key, value) {
        ok(
          await env.fetch(checked(key), {
            method: "PUT",
            headers: JSON_HEADERS,
            body: JSON.stringify(value),
          }),
        );
      },
    },
    async resumeQueue() {
      if (play === undefined) return;
      const body = JSON.stringify({ play });
      play = undefined;
      // A preview alert never came from the queue.
      if (preview !== null) return;
      // The server answers 204 for any play; a lost request ends at `widgetDuration`.
      await env.fetch(RUNTIME_PATHS.resume(id), { method: "POST", headers: JSON_HEADERS, body });
    },
    sanitize: (text) =>
      text
        // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping them is the point.
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
        .replace(
          /[&<>"']/g,
          (c) =>
            ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
        ),
    getOverlayStatus: () => ({ connected: ready, ...(instance && { instance }) }),
  };
}
