// SPDX-License-Identifier: AGPL-3.0-only
// Source startup (#161) against a fake Streamer.bot WebSocket speaking the documented handshake
// (https://docs.streamer.bot/api/websocket/guide/authentication, .../api/websocket/requests).

import { readFileSync } from "node:fs";
import type { ChatMessage, ConnectionStatus, DataSource } from "@hypedesk/shared";
import { afterEach, describe, expect, it } from "vitest";
import { createBus } from "../../src/bus/index.ts";
import { openDb, settings } from "../../src/db/index.ts";
import { type SecretBackend, SecretStore } from "../../src/secrets/index.ts";
import {
  createSourceStartup,
  SOURCE_FACTORIES,
  type SourceFactories,
} from "../../src/sources/startup.ts";
import { createStreamerbotSource } from "../../src/sources/streamerbot/index.ts";

const PASSWORD = "hunter2-test";
const SALT = "c2FsdA==";
const CHALLENGE = "Y2hhbGxlbmdl";
// challengeResponse(PASSWORD, SALT, CHALLENGE), see protocol-auth.test.ts.
const EXPECTED_AUTH = "5zDzEe0ctpD/rjJko1vDVFjXK+VoeBe2v+C4+FzXDvs=";

// biome-ignore lint/suspicious/noExplicitAny: protocol frames are untyped JSON
type Frame = any;
const CHAT = JSON.parse(
  readFileSync(new URL("./streamerbot/fixtures/Twitch.ChatMessage.json", import.meta.url), "utf8"),
);

class FakeWS {
  static sockets: FakeWS[] = [];
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number; reason: string }) => void;
  onerror?: () => void;
  onopen?: () => void;
  closed = false;
  constructor(readonly url: string) {
    FakeWS.sockets.push(this);
    this.recv({ request: "Hello", info: {}, authentication: { salt: SALT, challenge: CHALLENGE } });
  }
  recv(m: Frame) {
    queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(m) }));
  }
  send(raw: string) {
    const m = JSON.parse(raw);
    const ok = { id: m.id, status: "ok" };
    if (m.request === "Authenticate")
      this.recv(m.authentication === EXPECTED_AUTH ? ok : { id: m.id, status: "error" });
    else if (m.request === "GetActions") this.recv({ ...ok, actions: [] });
    else this.recv(ok);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    queueMicrotask(() => this.onclose?.({ code: 1000, reason: "" }));
  }
  chat() {
    this.recv(CHAT);
  }
}

const memory = (): SecretBackend => {
  const m = new Map<string, string>();
  return {
    get: async (n) => m.get(n) ?? null,
    set: async (n, v) => void m.set(n, v),
    delete: async (n) => m.delete(n),
  };
};

const settle = () => new Promise((r) => setTimeout(r, 20));

const sb = (platform: "twitch" | "kick") => ({
  secret: "streamerbot.password" as const,
  create: ({ secrets }: { secrets: SecretStore }) =>
    createStreamerbotSource({
      platform,
      secrets,
      WebSocket: FakeWS as never,
      actionTimeoutMs: 200,
    }),
});

async function setup(stored?: string[], detected = true) {
  FakeWS.sockets = [];
  const db = await openDb();
  const store = settings(db);
  if (stored) await store.set("sources.enabled", stored);
  const secrets = new SecretStore(memory());
  const bus = createBus();
  const factories: SourceFactories = {
    "twitch:streamerbot": sb("twitch"),
    "kick:streamerbot": sb("kick"),
  };
  const status = new Map<string, ConnectionStatus>();
  const tracked = new Set<string>();
  const startup = createSourceStartup({
    bus,
    secrets,
    settings: store,
    factories,
    detect: async () => ({
      streamerbot: { status: detected ? "auth_required" : "not_found", url: "" },
      tikfinity: { status: "not_found", url: "" },
    }),
  });
  const track = (s: DataSource) => {
    tracked.add(s.id);
    const off = s.onStatus((st) => status.set(s.id, st));
    return () => {
      off();
      tracked.delete(s.id);
    };
  };
  return { db, store, secrets, bus, startup, status, tracked, track };
}

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

describe("source startup", () => {
  it("defaults to Twitch when Streamer.bot is detected and nothing is stored", async () => {
    const t = await setup();
    cleanup = t.startup.stop;
    await t.secrets.set("streamerbot.password", PASSWORD);
    await t.startup.start(t.track);
    await settle();
    expect(t.startup.enabled()).toEqual(["twitch:streamerbot"]);
    expect(t.status.get("twitch:streamerbot")).toBe("connected");
    const got: ChatMessage[] = [];
    t.bus.onMessage((m) => got.push(m));
    FakeWS.sockets[0]?.chat();
    await settle();
    expect(got).toHaveLength(1);
  });

  it("starts nothing by default when Streamer.bot is not detected", async () => {
    const t = await setup(undefined, false);
    cleanup = t.startup.stop;
    await t.startup.start(t.track);
    expect(t.startup.enabled()).toEqual([]);
    expect(t.tracked.size).toBe(0);
  });

  it("starts the stored selection, ignoring unknown ids", async () => {
    const t = await setup(["kick:streamerbot", "nope:x"]);
    cleanup = t.startup.stop;
    await t.secrets.set("streamerbot.password", PASSWORD);
    await t.startup.start(t.track);
    await settle();
    expect(t.startup.enabled()).toEqual(["kick:streamerbot"]);
    expect([...t.tracked]).toEqual(["kick:streamerbot"]);
    expect(t.status.get("kick:streamerbot")).toBe("connected");
  });

  it("without a password the source shows an error, then setting it reconnects", async () => {
    const t = await setup(["twitch:streamerbot"]);
    cleanup = t.startup.stop;
    await t.startup.start(t.track);
    await settle();
    expect(t.status.get("twitch:streamerbot")).toBe("error");
    await t.secrets.set("streamerbot.password", PASSWORD);
    await t.startup.secretChanged("streamerbot.password");
    await settle();
    expect(t.status.get("twitch:streamerbot")).toBe("connected");
  });

  it("changing the selection persists it and starts/stops sources live", async () => {
    const t = await setup(["twitch:streamerbot"]);
    cleanup = t.startup.stop;
    await t.secrets.set("streamerbot.password", PASSWORD);
    await t.startup.start(t.track);
    await settle();
    const twitchSocket = FakeWS.sockets[0];
    await t.startup.setEnabled(["kick:streamerbot"]);
    await settle();
    expect(await t.store.get("sources.enabled")).toEqual(["kick:streamerbot"]);
    expect([...t.tracked]).toEqual(["kick:streamerbot"]);
    expect(twitchSocket?.closed).toBe(true);
    expect(t.status.get("kick:streamerbot")).toBe("connected");
    await expect(t.startup.setEnabled(["evil"])).rejects.toThrow(/Unknown source/);
  });

  it("stop() disconnects every source", async () => {
    const t = await setup(["twitch:streamerbot", "kick:streamerbot"]);
    await t.secrets.set("streamerbot.password", PASSWORD);
    await t.startup.start(t.track);
    await settle();
    await t.startup.stop();
    expect(FakeWS.sockets.every((s) => s.closed)).toBe(true);
    expect(t.tracked.size).toBe(0);
  });
});

describe("SOURCE_FACTORIES", () => {
  it("registers TikFinity (#32) without a secret", () => {
    const f = SOURCE_FACTORIES["tiktok:tikfinity"];
    expect(f?.secret).toBeUndefined();
    const s = f?.create({ secrets: new SecretStore(memory()) });
    expect([s?.id, s?.kind]).toEqual(["tiktok:tikfinity", "tikfinity"]);
  });
});
