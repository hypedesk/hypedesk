// SPDX-License-Identifier: AGPL-3.0-only
import type {
  Capabilities,
  ChatMessage,
  ConnectionStatus,
  DataSource,
  Message,
  MessageDeletion,
  ViewerStats,
} from "@hypedesk/shared";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { type Bus, createBus } from "../../src/bus/index.ts";
import { MessageError } from "../../src/messages.ts";
import { type SecretBackend, SecretStore } from "../../src/secrets/index.ts";
import { BRIDGE_PACK } from "../../src/sources/streamerbot/bridge/pack.generated.ts";

const SECRET = "hunter2-very-secret";

const caps = (over: Partial<Capabilities> = {}): Capabilities => ({
  readChat: true,
  readEvents: true,
  viewerCount: true,
  sendMessage: true,
  replyMessage: false,
  deleteMessage: true,
  timeout: true,
  ban: false,
  updateStreamInfo: false,
  polls: false,
  ...over,
});

function fakeSource(id = "twitch:streamerbot", capabilities = caps()) {
  const subs = {
    status: new Set<(s: ConnectionStatus, d?: Message) => void>(),
    message: new Set<(m: ChatMessage) => void>(),
    stats: new Set<(s: ViewerStats) => void>(),
    del: new Set<(d: MessageDeletion) => void>(),
  };
  const on =
    <T>(set: Set<T>) =>
    (cb: T) => {
      set.add(cb);
      return () => void set.delete(cb);
    };
  const calls: string[] = [];
  const source = {
    id,
    platform: "twitch",
    kind: "streamerbot",
    capabilities,
    connect: vi.fn(async () => void calls.push("connect")),
    disconnect: vi.fn(async () => void calls.push("disconnect")),
    onStatus: on(subs.status),
    onMessage: on(subs.message),
    onEvent: () => () => {},
    onStats: on(subs.stats),
    onDelete: on(subs.del),
    sendMessage: vi.fn(async () => {}),
    deleteMessage: vi.fn(async () => {}),
    timeout: vi.fn(async () => {
      throw new MessageError("streamerbot.unknownUser");
    }),
    ban: vi.fn(async () => {}),
  } satisfies DataSource;
  const emit = <T extends unknown[]>(set: Set<(...a: T) => void>, ...a: T) => {
    for (const cb of set) cb(...a);
  };
  return { source, subs, calls, emit };
}

const message: ChatMessage = {
  id: "twitch:m1",
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  user: { platform: "twitch", id: "u1", login: "user1", displayName: "User 1", badges: [] },
  text: "hi",
  fragments: [{ type: "text", text: "hi" }],
  timestamp: 1,
} as unknown as ChatMessage;

function memoryBackend(): SecretBackend {
  const data = new Map<string, string>();
  return {
    get: async (n) => data.get(n) ?? null,
    set: async (n, v) => void data.set(n, v),
    delete: async (n) => data.delete(n),
  };
}

let bus: Bus;
let api: ApiServer;
let base: string;
let fake: ReturnType<typeof fakeSource>;

beforeEach(async () => {
  bus = createBus();
  fake = fakeSource();
  api = await startApi({ bus, secrets: new SecretStore(memoryBackend()), port: 0 });
  base = `http://127.0.0.1:${api.port}`;
  bus.addSource(fake.source);
  api.addSource(fake.source);
});
afterEach(() => api.close());

const json = (path: string, body: unknown, method = "POST", headers: Record<string, string> = {}) =>
  fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

describe("binding and hardening", () => {
  test("listens on 127.0.0.1 only", () => {
    // `address` comes from the bound socket (server.address()), not from the configuration.
    expect(api.address).toBe("127.0.0.1");
  });

  test("rejects a foreign Host header (DNS rebinding)", async () => {
    const { request } = await import("node:http");
    const status = await new Promise<number | undefined>((resolve, reject) => {
      request(`${base}/api/sources`, { headers: { host: `evil.example:${api.port}` } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      })
        .on("error", reject)
        .end();
    });
    expect(status).toBe(403);
  });

  test("rejects a cross-site Origin and Origin: null", async () => {
    for (const origin of ["https://evil.example", "null", "http://localhost:1"]) {
      const res = await json("/api/actions/twitch/send", { text: "x" }, "POST", { origin });
      expect(res.status).toBe(403);
    }
    expect(fake.source.sendMessage).not.toHaveBeenCalled();
  });

  test("accepts same-origin", async () => {
    const res = await json("/api/actions/twitch/send", { text: "x" }, "POST", { origin: base });
    expect(res.status).toBe(204);
  });

  test("accepts only the explicitly allowed extra origins", async () => {
    const dev = "http://localhost:5173";
    const extra = await startApi({
      bus: createBus(),
      secrets: new SecretStore(memoryBackend()),
      port: 0,
      allowedOrigins: [dev],
    });
    try {
      const url = `http://127.0.0.1:${extra.port}/api/sources`;
      expect((await fetch(url, { headers: { origin: dev } })).status).toBe(200);
      expect((await fetch(url, { headers: { origin: "http://localhost:1" } })).status).toBe(403);
    } finally {
      await extra.close();
    }
  });

  test("mutations require a JSON content type", async () => {
    const res = await fetch(`${base}/api/actions/twitch/send`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ text: "x" }),
    });
    expect(res.status).toBe(415);
    expect(fake.source.sendMessage).not.toHaveBeenCalled();
  });
});

describe("actions", () => {
  test("send goes to the bus action source", async () => {
    expect((await json("/api/actions/twitch/send", { text: "hello" })).status).toBe(204);
    expect(fake.source.sendMessage).toHaveBeenCalledWith("hello", undefined);
  });

  test("delete, timeout and ban map to the source methods", async () => {
    await json("/api/actions/twitch/delete", { messageId: "twitch:m1" });
    expect(fake.source.deleteMessage).toHaveBeenCalledWith("twitch:m1");
    const t = await json("/api/actions/twitch/timeout", { userId: "u1", seconds: 60 });
    expect(t.status).toBe(502);
    expect(await t.json()).toEqual({ error: "streamerbot.unknownUser" });
    expect(fake.source.timeout).toHaveBeenCalledWith("u1", 60, undefined);
  });

  test("400 on an invalid body, unknown platform or unknown action", async () => {
    expect((await json("/api/actions/twitch/send", { text: "" })).status).toBe(400);
    expect((await json("/api/actions/twitch/timeout", { userId: "u1", seconds: -1 })).status).toBe(
      400,
    );
    expect((await json("/api/actions/myspace/send", { text: "x" })).status).toBe(400);
    expect((await json("/api/actions/twitch/explode", {})).status).toBe(404);
    expect(fake.source.sendMessage).not.toHaveBeenCalled();
  });

  test("501 when the source lacks the capability, 404 when no source", async () => {
    expect((await json("/api/actions/twitch/ban", { userId: "u1" })).status).toBe(501);
    expect((await json("/api/actions/twitch/send", { text: "x", replyToId: "m" })).status).toBe(
      501,
    );
    expect(fake.source.ban).not.toHaveBeenCalled();
    expect((await json("/api/actions/kick/send", { text: "x" })).status).toBe(404);
  });
});

describe("sources", () => {
  test("lists sources with their last status and unsupported reasons", async () => {
    Object.assign(fake.source, { unsupported: { ban: { code: "streamerbot.noAuth" } } });
    fake.emit(fake.subs.status, "error", {
      code: "source.wrongPassword",
      params: { service: "Streamer.bot" },
    });
    const list = await (await fetch(`${base}/api/sources`)).json();
    expect(list).toEqual([
      {
        id: "twitch:streamerbot",
        platform: "twitch",
        kind: "streamerbot",
        capabilities: caps(),
        unsupported: { ban: { code: "streamerbot.noAuth" } },
        status: "error",
        detail: { code: "source.wrongPassword", params: { service: "Streamer.bot" } },
      },
    ]);
  });

  test("manual reconnect = disconnect() then connect()", async () => {
    expect((await json("/api/sources/twitch:streamerbot/reconnect", {})).status).toBe(204);
    expect(fake.calls).toEqual(["disconnect", "connect"]);
    expect((await json("/api/sources/nope/reconnect", {})).status).toBe(404);
  });
});

describe("streamerbot bridge pack (#191)", () => {
  test("serves the import string and the .sb download", async () => {
    const text = await fetch(`${base}/api/streamerbot/bridge`);
    expect(text.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(await text.text()).toBe(BRIDGE_PACK);
    const file = await fetch(`${base}/api/streamerbot/bridge.sb`);
    expect(file.headers.get("content-disposition")).toBe(
      'attachment; filename="HypeDeskBridge.sb"',
    );
    expect(await file.text()).toBe(BRIDGE_PACK);
  });

  test("check re-reads the pack on Streamer.bot sources and reports its status", async () => {
    Object.assign(fake.source, {
      capabilities: caps({ deleteMessage: false }),
      unsupported: { deleteMessage: { code: "streamerbot.noBridge", params: { action: "A" } } },
      refreshCapabilities: vi.fn(async () => {
        Object.assign(fake.source, { capabilities: caps(), unsupported: {} });
      }),
    });
    const res = await json("/api/streamerbot/bridge/check", {});
    expect(await res.json()).toEqual({
      installed: true,
      status: { code: "streamerbot.bridgeInstalled", params: { action: "HypeDesk Bridge" } },
    });
    expect(
      (fake.source as unknown as { refreshCapabilities: () => void }).refreshCapabilities,
    ).toHaveBeenCalledOnce();
  });

  test("check reports a missing pack, or no connection", async () => {
    const noBridge = { code: "streamerbot.noBridge", params: { action: "HypeDesk Bridge" } };
    Object.assign(fake.source, {
      capabilities: caps({ deleteMessage: false }),
      unsupported: { deleteMessage: noBridge },
    });
    expect(await (await json("/api/streamerbot/bridge/check", {})).json()).toEqual({
      installed: false,
      status: noBridge,
    });
    Object.assign(fake.source, {
      unsupported: { deleteMessage: { code: "source.notConnected" } },
    });
    expect(await (await json("/api/streamerbot/bridge/check", {})).json()).toEqual({
      installed: false,
      status: { code: "source.notConnected", params: { service: "Streamer.bot" } },
    });
  });

  test("check reports an outdated pack, so the user imports it again (#60)", async () => {
    const outdated = { code: "streamerbot.bridgeOutdated", params: { action: "HypeDesk Bridge" } };
    Object.assign(fake.source, {
      capabilities: caps({ updateStreamInfo: false }),
      unsupported: { updateStreamInfo: outdated },
    });
    expect(await (await json("/api/streamerbot/bridge/check", {})).json()).toEqual({
      installed: false,
      status: outdated,
    });
  });

  test("check sends a status frame with the new capabilities, without a reconnect", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${api.port}/api/ws`);
    const frames: { type: string; data: { capabilities?: Capabilities } }[] = [];
    // The alert queue's frames (#59) have their own tests.
    ws.onmessage = (e) => {
      const f = JSON.parse(String(e.data));
      if (!["alerts", "streamInfo", "goals", "polls"].includes(f.type)) frames.push(f);
    };
    await new Promise((r) => {
      ws.onopen = r;
    });
    Object.assign(fake.source, {
      refreshCapabilities: async () =>
        Object.assign(fake.source, { capabilities: caps({ ban: true }) }),
    });
    await json("/api/streamerbot/bridge/check", {});
    await vi.waitFor(() => expect(frames).toHaveLength(2));
    expect(frames[1]?.data.capabilities?.ban).toBe(true);
    expect(fake.calls).toEqual([]);
    ws.close();
  });
});

describe("config and secrets", () => {
  test("read/action source selection goes to the bus and is reported back", async () => {
    const spy = vi.spyOn(bus, "setActionSource");
    const res = await json("/api/config/sources/twitch", { action: "twitch:streamerbot" }, "PUT");
    expect(res.status).toBe(204);
    expect(spy).toHaveBeenCalledWith("twitch", "twitch:streamerbot");
    const config = async () =>
      ((await (await fetch(`${base}/api/config`)).json()) as { sources: unknown }).sources;
    expect(await config()).toEqual({ twitch: { action: "twitch:streamerbot" } });
    await json("/api/config/sources/twitch", { action: null }, "PUT");
    expect(spy).toHaveBeenLastCalledWith("twitch", undefined);
    expect(await config()).toEqual({});
  });

  test("secrets are write-only: only set / not set is ever returned", async () => {
    expect((await json("/api/secrets/obs.password", { value: SECRET }, "PUT")).status).toBe(204);
    const text = await (await fetch(`${base}/api/config`)).text();
    expect(text).not.toContain(SECRET);
    expect(JSON.parse(text).secrets).toEqual({
      persistent: true,
      status: {
        "streamerbot.password": "not set",
        "obs.password": "set",
        "streamlabs.token": "not set",
      },
    });
    expect((await json("/api/secrets/obs.password", {}, "DELETE")).status).toBe(204);
    // The Go Live backup belongs to the core (#533).
    for (const method of ["PUT", "DELETE"])
      expect((await json("/api/secrets/golive.backup", { value: SECRET }, method)).status).toBe(
        400,
      );
    expect((await json("/api/secrets/aws.key", { value: "x" }, "PUT")).status).toBe(400);
    expect((await json("/api/secrets/obs.password", { value: "" }, "PUT")).status).toBe(400);
  });

  test("startup selection is read and changed; secret writes reconnect sources (#161)", async () => {
    await api.close();
    const calls: unknown[] = [];
    let enabled = ["twitch:streamerbot"];
    api = await startApi({
      bus,
      secrets: new SecretStore(memoryBackend()),
      port: 0,
      startup: {
        available: ["twitch:streamerbot", "kick:streamerbot"],
        enabled: () => enabled,
        setEnabled: async (ids) => {
          if (ids.includes("evil")) throw new RangeError("Unknown source: evil");
          enabled = ids;
        },
        secretChanged: async (name) => void calls.push(name),
      },
    });
    base = `http://127.0.0.1:${api.port}`;
    const config = async () => (await (await fetch(`${base}/api/config`)).json()).startup;
    expect(await config()).toEqual({
      available: ["twitch:streamerbot", "kick:streamerbot"],
      enabled: ["twitch:streamerbot"],
    });
    expect(
      (await json("/api/config/startup", { enabled: ["kick:streamerbot"] }, "PUT")).status,
    ).toBe(204);
    expect((await config()).enabled).toEqual(["kick:streamerbot"]);
    expect((await json("/api/config/startup", { enabled: ["evil"] }, "PUT")).status).toBe(400);
    expect((await json("/api/config/startup", { enabled: "x" }, "PUT")).status).toBe(400);
    await json("/api/secrets/streamerbot.password", { value: SECRET }, "PUT");
    await json("/api/secrets/streamerbot.password", {}, "DELETE");
    expect(calls).toEqual(["streamerbot.password", "streamerbot.password"]);
  });
});

describe("websocket", () => {
  const open = async (headers?: Record<string, string>) => {
    const ws = new WebSocket(`ws://127.0.0.1:${api.port}/api/ws`, { headers } as never);
    const frames: { type: string; data: unknown }[] = [];
    // The alert queue's frames (#59) have their own tests.
    ws.onmessage = (e) => {
      const f = JSON.parse(String(e.data));
      if (!["alerts", "streamInfo", "goals", "polls"].includes(f.type)) frames.push(f);
    };
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    return { ws, frames };
  };

  test("a status frame carries the connected account once the source knows it", async () => {
    const { ws, frames } = await open();
    Object.assign(fake.source, { account: { login: "streamer_tw", displayName: "Streamer_TW" } });
    fake.emit(fake.subs.status, "connected");
    await vi.waitFor(() => expect(frames).toHaveLength(2));
    expect(frames[1]?.data).toMatchObject({
      sourceId: "twitch:streamerbot",
      account: { login: "streamer_tw", displayName: "Streamer_TW" },
    });
    ws.close();
  });

  test("a status frame carries the current capabilities and unsupported reasons", async () => {
    const { ws, frames } = await open();
    Object.assign(fake.source, {
      capabilities: caps({ sendMessage: false }),
      unsupported: { sendMessage: { code: "streamerbot.noAuth" } },
    });
    fake.emit(fake.subs.status, "connected");
    await vi.waitFor(() => expect(frames).toHaveLength(2));
    expect(frames[1]?.data).toEqual({
      sourceId: "twitch:streamerbot",
      status: "connected",
      capabilities: caps({ sendMessage: false }),
      unsupported: { sendMessage: { code: "streamerbot.noAuth" } },
    });
    ws.close();
  });

  test("sends statuses on connect, then streams bus output", async () => {
    const { ws, frames } = await open();
    fake.emit(fake.subs.status, "connected");
    fake.emit(fake.subs.message, message);
    fake.emit(fake.subs.stats, { platform: "twitch", viewers: 3, updatedAt: 1 });
    fake.emit(fake.subs.del, {
      scope: "message",
      messageId: "twitch:m1",
      platform: "twitch",
      sourceId: "twitch:streamerbot",
      timestamp: 2,
    });
    await vi.waitFor(() => expect(frames).toHaveLength(5));
    expect(frames.map((f) => f.type)).toEqual(["status", "status", "message", "stats", "delete"]);
    expect(frames[0]?.data).toEqual({
      sourceId: "twitch:streamerbot",
      status: "disconnected",
      capabilities: caps(),
    });
    const del = frames[4]?.data as { affected: ChatMessage[] } | undefined;
    expect(del?.affected[0]?.deleted).toBe(true);
    ws.close();
  });

  test("a new client gets the session as replay frames before live ones (#153)", async () => {
    const at = Date.now();
    const m1 = { ...message, timestamp: at, raw: { x: "payload" } };
    const m2 = { ...message, id: "twitch:m2", timestamp: at };
    const before = await open();
    fake.emit(fake.subs.message, m1);
    fake.emit(fake.subs.message, m2);
    fake.emit(fake.subs.stats, { platform: "twitch", viewers: 3, updatedAt: at });
    fake.emit(fake.subs.del, {
      scope: "message",
      messageId: "twitch:m1",
      platform: "twitch",
      sourceId: "twitch:streamerbot",
      timestamp: at,
    });
    await vi.waitFor(() => expect(before.frames).toHaveLength(5));

    // Reload mid-session: the replay shows what the first client ended up with.
    const after = await open();
    await vi.waitFor(() => expect(after.frames).toHaveLength(4));
    expect(after.frames.map((f) => [f.type, (f as { replay?: true }).replay])).toEqual([
      ["status", undefined],
      ["stats", true],
      ["message", true],
      ["message", true],
    ]);
    expect(after.frames.slice(2).map((f) => f.data)).toEqual([
      { ...message, timestamp: at, deleted: true },
      m2,
    ]);
    expect(after.frames[1]?.data).toEqual(before.frames[3]?.data);

    fake.emit(fake.subs.message, { ...message, id: "twitch:m3", timestamp: at });
    await vi.waitFor(() => expect(after.frames).toHaveLength(5));
    expect(after.frames[4]).toEqual({ type: "message", data: { ...m2, id: "twitch:m3" } });
    before.ws.close();
    after.ws.close();
  });
});

test("rejects a cross-site WebSocket handshake", async () => {
  const ws = new WebSocket(`ws://127.0.0.1:${api.port}/api/ws`, {
    headers: { origin: "https://evil.example" },
  } as never);
  const outcome = await new Promise((resolve) => {
    ws.onopen = () => resolve("open");
    ws.onerror = () => resolve("error");
  });
  expect(outcome).toBe("error");
});
