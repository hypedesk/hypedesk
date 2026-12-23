// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, expect, test, vi } from "vitest";
import { createCoreHost } from "../../src/lib/core-host.ts";
import { CoreError } from "../../src/lib/messages.ts";

class FakeSocket {
  static all: FakeSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  close() {
    this.closed = true;
  }
  frame(type: string, data: unknown, replay?: true) {
    this.onmessage?.({ data: JSON.stringify({ type, data, replay }) });
  }
}

const caps = { readChat: true };
const listed = [
  {
    id: "twitch:streamerbot",
    platform: "twitch",
    kind: "streamerbot",
    capabilities: caps,
    status: "connecting",
  },
];

function setup() {
  FakeSocket.all = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) =>
    url.endsWith("/api/sources") && !init
      ? new Response(JSON.stringify(listed))
      : new Response(null, { status: 204 }),
  );
  const host = createCoreHost({
    base: "http://127.0.0.1:4848",
    fetch: fetch as typeof globalThis.fetch,
    WebSocket: FakeSocket as never,
  });
  const ws = () => FakeSocket.all.at(-1) as FakeSocket;
  return { host, fetch, ws };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => vi.useRealTimers());

test("connects to the core WebSocket and lists sources on open", async () => {
  const { host, ws } = setup();
  expect(ws().url).toBe("ws://127.0.0.1:4848/api/ws");
  ws().onopen?.();
  await flush();
  expect(host.sources.get()).toEqual(listed);
  ws().frame("status", { sourceId: "twitch:streamerbot", status: "connected" });
  expect(host.sources.get()[0]?.status).toBe("connected");
  host.close();
});

test("a changed frame tells listeners what changed in the core (#262)", () => {
  const { host, ws } = setup();
  const seen: unknown[] = [];
  const off = host.onChanged((change) => seen.push(change));
  ws().frame("changed", { what: "theme" });
  ws().frame("changed", { what: "layouts", id: "main" });
  off();
  ws().frame("changed", { what: "theme" });
  expect(seen).toEqual([{ what: "theme" }, { what: "layouts", id: "main" }]);
  host.close();
});

test("a busy chat does not make a reconnect deliver old events again (#517)", () => {
  const { host, ws } = setup();
  const got: string[] = [];
  host.onEvent((e) => got.push(e.id));
  const gift = { id: "gift-1", platform: "tiktok" };
  ws().frame("event", gift);
  for (let i = 0; i < 20_001; i++) ws().frame("message", { id: `twitch:${i}` });
  ws().frame("event", gift, true);
  expect(got).toEqual(["gift-1"]);
});

test("keeps the latest stream info (#517)", () => {
  const { host, ws } = setup();
  expect(host.streamInfo.get()).toBeUndefined();
  ws().frame("streamInfo", { platforms: { twitch: { title: "one" } } }, true);
  ws().frame("streamInfo", { platforms: { twitch: { title: "two" } } });
  expect(host.streamInfo.get()).toEqual({ platforms: { twitch: { title: "two" } } });
});

test("a status frame replaces capabilities and unsupported reasons", async () => {
  const { host, ws } = setup();
  ws().onopen?.();
  await flush();
  ws().frame("status", {
    sourceId: "twitch:streamerbot",
    status: "connected",
    capabilities: { sendMessage: false },
    unsupported: { sendMessage: { code: "streamerbot.noAuth" } },
    account: { login: "streamer_tw" },
  });
  expect(host.sources.get()[0]).toMatchObject({
    status: "connected",
    capabilities: { sendMessage: false },
    unsupported: { sendMessage: { code: "streamerbot.noAuth" } },
    account: { login: "streamer_tw" },
  });
  ws().frame("status", {
    sourceId: "twitch:streamerbot",
    status: "connected",
    capabilities: { sendMessage: true },
  });
  expect(host.sources.get()[0]?.capabilities).toEqual({ sendMessage: true });
  expect(host.sources.get()[0]?.unsupported).toBeUndefined();
  host.close();
});

test("a status frame for an unknown source refetches the list", async () => {
  const { host, ws, fetch } = setup();
  ws().frame("status", {
    sourceId: "twitch:streamerbot",
    status: "error",
    detail: { code: "source.wrongPassword", params: { service: "Streamer.bot" } },
  });
  await flush();
  expect(fetch).toHaveBeenCalledWith("http://127.0.0.1:4848/api/sources");
  host.close();
});

test("keeps the latest stats per platform and notifies subscribers", () => {
  const { host, ws } = setup();
  const changed = vi.fn();
  host.stats.subscribe(changed);
  ws().frame("stats", { platform: "twitch", viewers: 10, updatedAt: 1 });
  ws().frame("stats", { platform: "kick", viewers: 5, updatedAt: 1 });
  ws().frame("stats", { platform: "twitch", viewers: 12, updatedAt: 2 });
  expect(host.stats.get().map((s) => [s.platform, s.viewers])).toEqual([
    ["twitch", 12],
    ["kick", 5],
  ]);
  expect(changed).toHaveBeenCalledTimes(3);
  host.close();
});

test("streams messages, events and deletions to listeners", () => {
  const { host, ws } = setup();
  const msg = vi.fn();
  const ev = vi.fn();
  const del = vi.fn();
  const off = host.onMessage(msg);
  host.onEvent(ev);
  host.onDelete(del);
  ws().frame("message", { id: "m" });
  ws().frame("event", { id: "e" });
  ws().frame("delete", { deletion: { scope: "message", messageId: "m" }, affected: [] });
  off();
  ws().frame("message", { id: "m2" });
  expect(msg.mock.calls).toEqual([[{ id: "m" }, { replay: false }]]);
  expect(ev.mock.calls).toEqual([[{ id: "e" }, { replay: false }]]);
  expect(del.mock.calls).toEqual([[{ scope: "message", messageId: "m" }]]);
  host.close();
});

test("flags replayed frames and drops what it already delivered (#153)", () => {
  const { host, ws } = setup();
  const msg = vi.fn();
  const ev = vi.fn();
  const del = vi.fn();
  host.onMessage(msg);
  host.onEvent(ev);
  host.onDelete(del);
  const m = { id: "twitch:m", platform: "twitch", sourceId: "twitch:sb", timestamp: 5 };
  ws().frame("message", m);
  ws().frame("event", { id: "e", platform: "twitch" });
  // The socket reconnects and the core replays the session, now with m deleted.
  ws().frame("message", { ...m, deleted: true }, true);
  ws().frame("message", { id: "twitch:m2" }, true);
  ws().frame("event", { id: "e", platform: "twitch" }, true);
  ws().frame("event", { id: "e", platform: "kick" }, true);
  expect(msg.mock.calls).toEqual([
    [m, { replay: false }],
    [{ id: "twitch:m2" }, { replay: true }],
  ]);
  expect(ev.mock.calls).toEqual([
    [{ id: "e", platform: "twitch" }, { replay: false }],
    [{ id: "e", platform: "kick" }, { replay: true }],
  ]);
  expect(del.mock.calls).toEqual([
    [
      {
        scope: "message",
        messageId: "twitch:m",
        platform: "twitch",
        sourceId: "twitch:sb",
        timestamp: 5,
      },
    ],
  ]);
  host.close();
});

test("hands the session so far to listeners that subscribe late, once (#194)", () => {
  const { host, ws } = setup();
  const m1 = { id: "twitch:m1", platform: "twitch" };
  const m2 = { id: "twitch:m2", platform: "twitch" };
  // The core replays the session as soon as the socket opens, before any widget is mounted.
  ws().frame("message", m1, true);
  ws().frame("message", m2, true);
  ws().frame("event", { id: "e", platform: "twitch" }, true);
  ws().frame("message", { id: "twitch:m3" });
  ws().frame("delete", {
    deletion: { scope: "message", messageId: "twitch:m2" },
    affected: [{ ...m2, deleted: true }],
  });
  const msg = vi.fn();
  const ev = vi.fn();
  host.onMessage(msg);
  host.onEvent(ev);
  expect(msg.mock.calls).toEqual([
    [m1, { replay: true }],
    [{ ...m2, deleted: true }, { replay: true }],
    [{ id: "twitch:m3" }, { replay: true }],
  ]);
  expect(ev.mock.calls).toEqual([[{ id: "e", platform: "twitch" }, { replay: true }]]);
  // A second replay (socket reconnect) and live frames reach it once.
  ws().frame("message", m1, true);
  ws().frame("message", { id: "twitch:m4" });
  expect(msg.mock.calls).toHaveLength(4);
  expect(msg.mock.calls[3]).toEqual([{ id: "twitch:m4" }, { replay: false }]);
  host.close();
});

test("reconnects after the core goes away and marks itself offline meanwhile", () => {
  vi.useFakeTimers();
  const { host, ws } = setup();
  const first = ws();
  first.onopen?.();
  expect(host.connected.get()).toBe(true);
  first.onclose?.();
  expect(host.connected.get()).toBe(false);
  vi.advanceTimersByTime(2000);
  expect(ws()).not.toBe(first);
  host.close();
  expect(ws().closed).toBe(true);
});

test("actions post JSON to the core by platform", async () => {
  const { host, fetch } = setup();
  await host.actions.sendMessage({ platform: "kick", text: "hi" });
  await host.actions.deleteMessage("twitch:abc");
  await host.actions.ban({ platform: "twitch", userId: "u1" });
  const posts = fetch.mock.calls.filter(([, init]) => init);
  expect(posts.map(([url, init]) => [url, init?.body])).toEqual([
    ["http://127.0.0.1:4848/api/actions/kick/send", '{"text":"hi"}'],
    ["http://127.0.0.1:4848/api/actions/twitch/delete", '{"messageId":"twitch:abc"}'],
    ["http://127.0.0.1:4848/api/actions/twitch/ban", '{"userId":"u1"}'],
  ]);
  expect(posts[0]?.[1]?.headers).toEqual({ "content-type": "application/json" });
  host.close();
});

test("reconnect posts to the core's manual reconnect for that source", async () => {
  const { host, fetch } = setup();
  await host.actions.reconnect("twitch:streamerbot");
  expect(fetch).toHaveBeenLastCalledWith(
    "http://127.0.0.1:4848/api/sources/twitch%3Astreamerbot/reconnect",
    expect.objectContaining({ method: "POST" }),
  );
});

test("updateStreamInfo posts to apply and rejects with the first refused platform (#60)", async () => {
  const calls: { url: string; body: unknown }[] = [];
  const host = createCoreHost({
    base: "http://x",
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return Response.json({
        results: [
          { platform: "twitch", ok: true },
          { platform: "kick", ok: false, error: { code: "streamerbot.bridgeOutdated" } },
        ],
      });
    }) as never,
    WebSocket: FakeSocket as never,
  });
  const body = { platforms: ["twitch", "kick"] as const, title: "t" };
  await expect(
    host.actions.updateStreamInfo({ ...body, platforms: [...body.platforms] }),
  ).rejects.toThrow("streamerbot.bridgeOutdated");
  expect(calls).toEqual([
    { url: "http://x/api/stream-info/apply", body: { platforms: ["twitch", "kick"], title: "t" } },
  ]);
  host.close();
});

test("a failed action rejects with a CoreError carrying the code and params", async () => {
  const failing = createCoreHost({
    base: "http://x",
    fetch: (async () =>
      Response.json(
        { error: "streamerbot.actionRefused", params: { platform: "kick", op: "ban" } },
        { status: 502 },
      )) as never,
    WebSocket: FakeSocket as never,
  });
  const err = await failing.actions.ban({ platform: "kick", userId: "u" }).catch((e) => e);
  expect(err).toBeInstanceOf(CoreError);
  expect(err).toMatchObject({
    message: "streamerbot.actionRefused",
    code: "streamerbot.actionRefused",
    params: { platform: "kick", op: "ban" },
  });
  await expect(
    failing.actions.updateStreamInfo({ platforms: ["kick"], title: "t" }),
  ).rejects.toThrow("streamerbot.actionRefused");
  const bare = createCoreHost({
    base: "http://x",
    fetch: (async () => new Response("oops", { status: 500 })) as never,
    WebSocket: FakeSocket as never,
  });
  await expect(bare.actions.ban({ platform: "kick", userId: "u" })).rejects.toThrow("HTTP 500");
  failing.close();
  bare.close();
});
