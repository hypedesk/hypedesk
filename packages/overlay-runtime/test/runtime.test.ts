// SPDX-License-Identifier: MIT
// The runtime against a fake widget socket: no browser, no server.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Alert,
  CLOSE_GONE,
  createRuntime,
  type LoadData,
  RUNTIME_SCRIPT,
  type RuntimeEnv,
  type ServerFrame,
  type StreamEvent,
} from "../src/index.ts";

class FakeSocket {
  static all: FakeSocket[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  close() {
    this.closed = true;
  }
  send(...frames: ServerFrame[]) {
    for (const f of frames) this.onmessage?.({ data: JSON.stringify(f) });
  }
  drop(code = 1006) {
    this.onclose?.({ code });
  }
}
const last = () => FakeSocket.all.at(-1) as FakeSocket;

const load: LoadData = {
  instance: { id: "alerts-h", name: "Alerts – horizontal", widgetId: "alert-box" },
  fieldData: { widgetDuration: 8, color: "#fff" },
  channel: { twitch: { login: "me" } },
  currency: { code: "USD", symbol: "$" },
};
let n = 0;
const ev = (e: Partial<StreamEvent> = {}): StreamEvent => ({
  id: `e${++n}`,
  platform: "twitch",
  sourceId: "s",
  type: "cheer",
  amount: 10,
  timestamp: n,
  ...e,
});

function setup(init: RuntimeEnv["init"] = { instance: load.instance }, search = "") {
  const window = new EventTarget();
  const seen: { type: string; detail: unknown }[] = [];
  for (const type of ["onWidgetLoad", "onEventReceived", "onSessionUpdate"])
    window.addEventListener(type, (e) => seen.push({ type, detail: (e as CustomEvent).detail }));
  const fetch = vi.fn(
    async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }),
  );
  const reload = vi.fn();
  const api = createRuntime({
    window,
    location: {
      protocol: "http:",
      host: "127.0.0.1:4849",
      pathname: "/w/alerts-h/",
      search,
      reload,
    },
    init,
    WebSocket: FakeSocket,
    fetch,
  });
  const listeners = () =>
    seen
      .filter((s) => s.type === "onEventReceived")
      .map((s) => (s.detail as { listener: string }).listener);
  return { api, seen, fetch, reload, listeners };
}

beforeEach(() => {
  FakeSocket.all = [];
  vi.useFakeTimers();
});

describe("connection", () => {
  it("opens the instance's socket on the widget origin", () => {
    setup();
    expect(last().url).toBe("ws://127.0.0.1:4849/w/alerts-h/ws");
  });

  it("takes the instance id from the path without an init block", () => {
    setup(undefined);
    expect(last().url).toBe("ws://127.0.0.1:4849/w/alerts-h/ws");
  });

  it("reconnects with growing backoff, and resets it after a load", () => {
    setup();
    last().drop();
    vi.advanceTimersByTime(499);
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all).toHaveLength(2);
    last().drop();
    vi.advanceTimersByTime(999);
    expect(FakeSocket.all).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all).toHaveLength(3);
    last().send({ type: "load", data: load });
    last().drop();
    vi.advanceTimersByTime(500);
    expect(FakeSocket.all).toHaveLength(4);
  });

  it("caps the backoff at 10 s", () => {
    setup();
    for (let i = 0; i < 10; i++) {
      last().drop();
      vi.advanceTimersByTime(10_000);
    }
    expect(FakeSocket.all).toHaveLength(11);
  });

  it("stops when the instance is gone", () => {
    setup();
    last().drop(CLOSE_GONE);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("reports its status", () => {
    const { api } = setup();
    expect(api.getOverlayStatus()).toEqual({ connected: false, instance: load.instance });
    last().send({ type: "load", data: load });
    expect(api.getOverlayStatus()).toEqual({ connected: true, instance: load.instance });
    last().drop();
    expect(api.getOverlayStatus().connected).toBe(false);
  });

  it("reloads the page when the widget is updated", () => {
    const { reload } = setup();
    last().send({ type: "reload" });
    expect(reload).toHaveBeenCalledOnce();
  });

  it("ignores frames that are not JSON objects", () => {
    const { seen } = setup();
    last().onmessage?.({ data: "nope" });
    last().onmessage?.({ data: "42" });
    expect(seen).toEqual([]);
  });
});

describe("onWidgetLoad", () => {
  it("fires once after the replay, with session data and recents but no event listeners", () => {
    const { seen } = setup();
    const cheer = ev({ amount: 100 });
    last().send(
      { type: "stats", data: { platform: "twitch", viewers: 5, updatedAt: 1 }, replay: true },
      { type: "event", data: cheer, replay: true },
      { type: "message", data: {} as never, replay: true },
      { type: "streamInfo", data: { mainPlatform: "twitch", platforms: {} }, replay: true },
      { type: "load", data: { ...load, goals: [] } },
    );
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      type: "onWidgetLoad",
      detail: {
        fieldData: load.fieldData,
        channel: load.channel,
        currency: load.currency,
        instance: load.instance,
        recents: [cheer],
        session: {
          totals: { bits: 100 },
          viewers: { twitch: { viewers: 5 } },
          goals: [],
          streamInfo: { mainPlatform: "twitch", platforms: {} },
        },
      },
    });
  });

  it("hands the replayed chat to onWidgetLoad, oldest first, without deleted messages", () => {
    const { seen } = setup();
    const msg = (id: string, userId = "u1") =>
      ({ id, platform: "twitch", text: id, user: { id: userId }, fragments: [] }) as never;
    last().send(
      { type: "message", data: msg("m1"), replay: true },
      { type: "message", data: msg("m2"), replay: true },
      { type: "message", data: msg("m3", "u2"), replay: true },
      { type: "message", data: msg("m4"), replay: true },
      {
        type: "delete",
        data: { scope: "message", platform: "twitch", messageId: "m1" } as never,
        replay: true,
      },
      {
        type: "delete",
        data: { scope: "user", platform: "twitch", userId: "u2" } as never,
        replay: true,
      },
      { type: "message", data: msg("m2"), replay: true },
      { type: "load", data: load },
    );
    const detail = seen[0]?.detail as { messages: { id: string }[] };
    expect(detail.messages.map((m) => m.id)).toEqual(["m2", "m4"]);
  });

  it("on reconnect rebuilds the session and sends settings and session updates instead", () => {
    const { seen } = setup();
    last().send(
      { type: "event", data: ev({ amount: 1 }), replay: true },
      { type: "load", data: load },
    );
    last().drop();
    vi.advanceTimersByTime(500);
    const fieldData = { ...load.fieldData, color: "#000" };
    last().send(
      { type: "event", data: ev({ amount: 7 }), replay: true },
      { type: "load", data: { ...load, fieldData } },
    );
    expect(seen.map((s) => s.type)).toEqual(["onWidgetLoad", "onEventReceived", "onSessionUpdate"]);
    expect(seen[1]?.detail).toEqual({ listener: "hypedesk:settings", event: { fieldData } });
    expect(seen[2]?.detail).toMatchObject({ session: { totals: { bits: 7 } } });
  });

  it("on reconnect with the same settings sends only the session update", () => {
    const { seen } = setup();
    last().send({ type: "load", data: load });
    last().drop();
    vi.advanceTimersByTime(500);
    last().send({ type: "load", data: structuredClone(load) });
    expect(seen.map((s) => s.type)).toEqual(["onWidgetLoad", "onSessionUpdate"]);
  });
});

describe("live frames", () => {
  const loaded = () => {
    const s = setup();
    last().send({ type: "load", data: load });
    s.seen.length = 0;
    return s;
  };

  it("dispatches the listeners of an event, then the session update", () => {
    const { seen, listeners } = loaded();
    last().send({ type: "event", data: ev({ type: "cheer", amount: 5 }) });
    expect(listeners()).toEqual(["cheer-latest", "hypedesk:event"]);
    expect(seen.at(-1)).toMatchObject({
      type: "onSessionUpdate",
      detail: { session: { totals: { bits: 5 } } },
    });
  });

  it("drops a repeated event", () => {
    const { seen } = loaded();
    const e = ev();
    last().send({ type: "event", data: e }, { type: "event", data: e });
    expect(seen).toHaveLength(3);
  });

  it("dispatches chat, deletions, button, store, goals, stream info and settings", () => {
    const { listeners, seen } = loaded();
    last().send(
      {
        type: "message",
        data: {
          id: "m1",
          platform: "twitch",
          sourceId: "s",
          user: {
            platform: "twitch",
            id: "u",
            login: "u",
            displayName: "U",
            badges: [],
            roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
          },
          text: "hi",
          fragments: [{ type: "text", text: "hi" }],
          timestamp: 1,
        } as never,
      },
      {
        type: "delete",
        data: {
          platform: "twitch",
          sourceId: "s",
          timestamp: 1,
          scope: "message",
          messageId: "m1",
        },
      },
      { type: "button", data: { field: "reset", value: "1" } },
      { type: "kvstore", data: { key: "k", value: 1 } },
      { type: "goals", data: [] },
      { type: "streamInfo", data: { mainPlatform: "kick", platforms: {} } },
      { type: "settings", data: { fieldData: { color: "#000" } } },
    );
    expect(listeners()).toEqual([
      "message",
      "hypedesk:message",
      "delete-message",
      "widget-button",
      "kvstore:update",
      "hypedesk:goals",
      "hypedesk:streamInfo",
      "hypedesk:settings",
    ]);
    // Goals and stream info are session data too.
    expect(seen.filter((s) => s.type === "onSessionUpdate")).toHaveLength(2);
  });

  it("sends a viewer count as a session update", () => {
    const { seen } = loaded();
    last().send({ type: "stats", data: { platform: "kick", viewers: 3, updatedAt: 1 } });
    expect(seen).toEqual([
      {
        type: "onSessionUpdate",
        detail: { session: expect.objectContaining({ viewers: { kick: expect.anything() } }) },
      },
    ]);
  });
});

describe("alert queue", () => {
  const alert: Alert = { id: "a1", event: ev({ type: "follow" }) };
  const loaded = () => {
    const s = setup();
    last().send({ type: "load", data: load });
    s.seen.length = 0;
    return s;
  };

  it("dispatches the queue's alert and releases it with resumeQueue", async () => {
    const { api, fetch, listeners } = loaded();
    last().send({ type: "alert", data: { alert, play: 3 } });
    expect(listeners()).toEqual(["hypedesk:alert"]);
    await api.resumeQueue();
    expect(fetch).toHaveBeenCalledWith("/w/alerts-h/resume", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ play: 3 }),
    });
    // Once per alert.
    await api.resumeQueue();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("does nothing without a current alert", async () => {
    const { api, fetch } = loaded();
    await api.resumeQueue();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends event:skip when the dashboard skips the current alert", async () => {
    const { api, fetch, listeners } = loaded();
    last().send({ type: "alert", data: { alert, play: 3 } }, { type: "skip", data: { play: 2 } });
    expect(listeners()).toEqual(["hypedesk:alert"]);
    last().send({ type: "skip", data: { play: 3 } });
    expect(listeners()).toEqual(["hypedesk:alert", "event:skip"]);
    await api.resumeQueue();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("never treats a replayed frame as a new alert", () => {
    const { listeners } = loaded();
    last().send({ type: "alert", data: { alert, play: 4 }, replay: true });
    expect(listeners()).toEqual([]);
  });
});

describe("preview session (#410)", () => {
  it("passes the page's preview token to the socket, also on reconnect", () => {
    setup({ instance: load.instance }, "?lang=es&preview=a%2Bb_c");
    expect(last().url).toBe("ws://127.0.0.1:4849/w/alerts-h/ws?preview=a%2Bb_c");
    last().drop();
    vi.advanceTimersByTime(500);
    expect(last().url).toBe("ws://127.0.0.1:4849/w/alerts-h/ws?preview=a%2Bb_c");
  });

  it("dispatches a preview alert, and resumeQueue never touches the queue", async () => {
    const { api, fetch, listeners } = setup({ instance: load.instance }, "?preview=tok");
    last().send({ type: "load", data: load });
    last().send({ type: "alert", data: { alert: { id: "a1", event: ev() }, play: 0 } });
    expect(listeners()).toContain("hypedesk:alert");
    await api.resumeQueue();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("store", () => {
  it("reads a value, undefined when missing", async () => {
    const { api, fetch } = setup();
    fetch.mockResolvedValueOnce(Response.json({ a: 1 }));
    expect(await api.store.get("scores")).toEqual({ a: 1 });
    expect(fetch).toHaveBeenLastCalledWith("/w/alerts-h/store/scores");
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect(await api.store.get("nope")).toBeUndefined();
  });

  it("writes a value as JSON", async () => {
    const { api, fetch } = setup();
    await api.store.set("scores", [1, 2]);
    expect(fetch).toHaveBeenLastCalledWith("/w/alerts-h/store/scores", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: "[1,2]",
    });
  });

  it("rejects bad keys and failed requests", async () => {
    const { api, fetch } = setup();
    await expect(api.store.get("../x")).rejects.toThrow(/key/);
    await expect(api.store.set("a b", 1)).rejects.toThrow(/key/);
    fetch.mockResolvedValueOnce(new Response(null, { status: 413 }));
    await expect(api.store.set("big", "x")).rejects.toThrow(/413/);
    fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(api.store.get("k")).rejects.toThrow(/500/);
  });
});

describe("sanitize", () => {
  it("escapes HTML and drops control characters", () => {
    const { api } = setup();
    expect(api.sanitize(`<img src=x onerror="a('b')">&\u0000\u0007ok\n`)).toBe(
      "&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;ok\n",
    );
  });
});

describe("RUNTIME_SCRIPT", () => {
  it("starts the runtime on a page and sets the HypeDesk global", () => {
    const window = new EventTarget() as EventTarget & { HypeDesk?: unknown };
    const init = { instance: { id: "chat-1", name: "Chat", widgetId: "chat" } };
    const document = { getElementById: () => ({ textContent: JSON.stringify(init) }) };
    const location = { protocol: "http:", host: "127.0.0.1:4849", pathname: "/w/x/", reload() {} };
    new Function("window", "document", "location", "WebSocket", "fetch", RUNTIME_SCRIPT)(
      window,
      document,
      location,
      FakeSocket,
      () => {},
    );
    expect(last().url).toBe("ws://127.0.0.1:4849/w/chat-1/ws");
    expect(window.HypeDesk).toMatchObject({ getOverlayStatus: expect.any(Function) });
  });
});
