// SPDX-License-Identifier: AGPL-3.0-only
// The Streamer.bot source against a fake WebSocket server that speaks the documented protocol
// (https://docs.streamer.bot/api/websocket/guide/authentication, .../api/websocket/requests).
import type {
  ChatMessage,
  ConnectionStatus,
  DataSource,
  Message,
  MessageDeletion,
} from "@hypedesk/shared";
import { afterEach, describe, expect, it } from "vitest";
import {
  BRIDGE_ACTION,
  createStreamerbotSource,
  type StreamerbotOptions,
} from "../../../src/sources/streamerbot/index.ts";

const PASSWORD = "hunter2-test";
const SALT = "c2FsdA==";
const CHALLENGE = "Y2hhbGxlbmdl";
// challengeResponse(PASSWORD, SALT, CHALLENGE), computed with OpenSSL (see protocol-auth.test.ts).
const EXPECTED_AUTH = "5zDzEe0ctpD/rjJko1vDVFjXK+VoeBe2v+C4+FzXDvs=";

interface Server {
  auth: boolean;
  bridge: boolean;
  /** Result the bridge broadcasts for each DoAction. */
  bridgeResult: { ok: boolean; error?: string } | null;
  /** GetBroadcaster reply; null answers with an error. */
  broadcaster?: Frame | null;
}

// Synthetic, shaped like the GetBroadcaster example in https://docs.streamer.bot/api/websocket/requests
// (Twitch `broadcastUser` is the login: spikes/streamerbot-actions times it out by it).
const BROADCASTER = {
  platforms: {
    twitch: {
      broadcastUser: "streamer_tw",
      broadcastUserName: "Streamer_TW",
      broadcastUserId: 100001,
    },
    kick: {
      broadcasterLogin: "streamer_kk",
      broadcasterUserName: "Streamer_KK",
      broadcasterUserId: "300001",
    },
    youtube: { broadcastUserName: "Streamer YT", broadcastUserId: "UC0000" },
  },
  connected: ["twitch", "kick", "youtube"],
  disconnected: [],
};

// biome-ignore lint/suspicious/noExplicitAny: protocol frames are untyped JSON
type Frame = any;

class FakeWS {
  static sockets: FakeWS[] = [];
  static server: Server;
  sent: Frame[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number; reason: string }) => void;
  onerror?: (e: unknown) => void;
  closed = false;

  // Frames arrive as microtasks, not timers: a whole handshake finishes before any real timer
  // (the source's 50 ms request timeouts) can fire, however slow the runner (#27).
  constructor(readonly url: string) {
    FakeWS.sockets.push(this);
    queueMicrotask(() => {
      this.onopen?.();
      this.recv({
        request: "Hello",
        info: { version: "1.0.7" },
        ...(FakeWS.server.auth ? { authentication: { salt: SALT, challenge: CHALLENGE } } : {}),
      });
    });
  }

  recv(m: Frame) {
    queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(m) }));
  }

  send(raw: string) {
    const m = JSON.parse(raw);
    this.sent.push(m);
    const s = FakeWS.server;
    const reply = (extra: object = {}) => this.recv({ id: m.id, status: "ok", ...extra });
    switch (m.request) {
      case "Authenticate":
        if (m.authentication === EXPECTED_AUTH) reply();
        else this.recv({ id: m.id, status: "error", error: "Authentication failed" });
        break;
      case "GetActions":
        reply({
          actions: s.bridge ? [{ id: "a1", name: BRIDGE_ACTION, enabled: true }] : [],
        });
        break;
      case "GetBroadcaster":
        if (s.broadcaster === null) this.recv({ id: m.id, status: "error", error: "nope" });
        else reply(s.broadcaster ?? BROADCASTER);
        break;
      case "SendMessage":
        if (s.auth) reply();
        else this.recv({ id: m.id, status: "error", error: "Authentication required" });
        break;
      case "DoAction":
        reply();
        if (s.bridgeResult)
          this.recv({
            event: { source: "General", type: "Custom" },
            data: { hypedesk: "result", id: m.args.hd_id, ...s.bridgeResult },
          });
        break;
      default:
        reply();
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    queueMicrotask(() => this.onclose?.({ code: 1000, reason: "" }));
  }

  /** Server-side drop. */
  drop() {
    this.closed = true;
    this.onclose?.({ code: 1006, reason: "gone" });
  }
}

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

function setup(server: Partial<Server> = {}, opts: Partial<StreamerbotOptions> = {}) {
  FakeWS.sockets = [];
  FakeWS.server = { auth: true, bridge: true, bridgeResult: { ok: true }, ...server };
  // Typed as the common interface: `unsupported` comes from DataSource (BRIEF §4), not a source-specific type.
  const source: DataSource = createStreamerbotSource({
    secrets: { get: async () => (server.auth === false ? null : PASSWORD) },
    WebSocket: FakeWS as never,
    sendIntervalMs: 0,
    actionTimeoutMs: 50,
    ...opts,
  });
  const statuses: [ConnectionStatus, Message | undefined][] = [];
  source.onStatus((s, d) => statuses.push([s, d]));
  const ws = () => FakeWS.sockets.at(-1) as FakeWS;
  const sent = (request: string) => ws().sent.filter((m) => m.request === request);
  return { source, statuses, ws, sent };
}

const chat = (userId = "200021", login = "Viewer21") => ({
  event: { source: "Twitch", type: "ChatMessage" },
  timeStamp: "2026-12-01T18:30:00.000Z",
  data: {
    messageId: "m1",
    user: { id: userId, login, name: login, type: "twitch", role: 1 },
    text: "hello",
    parts: [{ type: "text", text: "hello" }],
    createdAt: "2026-12-01T18:30:00.000Z",
  },
});

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

async function connected(server: Partial<Server> = {}, opts: Partial<StreamerbotOptions> = {}) {
  const t = setup(server, opts);
  cleanup = () => t.source.disconnect();
  await t.source.connect();
  return t;
}

describe("streamerbot source: connection", () => {
  it("authenticates with the challenge-response from the docs, without sending the password", async () => {
    const { source, sent, ws } = await connected();
    expect(source.id).toBe("twitch:streamerbot");
    expect(sent("Authenticate")).toEqual([
      expect.objectContaining({ authentication: EXPECTED_AUTH }),
    ]);
    expect(JSON.stringify(ws().sent)).not.toContain(PASSWORD);
    expect(ws().url).toBe("ws://127.0.0.1:8080/");
  });

  it("subscribes to an explicit Twitch list, never '*'", async () => {
    const { sent } = await connected();
    const [sub] = sent("Subscribe");
    expect(sub.events.Twitch).toEqual(
      expect.arrayContaining(["ChatMessage", "Follow", "Cheer", "Raid", "ChatMessageDeleted"]),
    );
    expect(sub.events.General).toEqual(["Custom"]);
    expect(JSON.stringify(sub.events)).not.toContain("*");
    expect(Object.keys(sub.events).sort()).toEqual(["General", "Twitch"]);
  });

  it("reads the connected account from GetBroadcaster", async () => {
    const twitch = await connected();
    expect(twitch.source.account).toEqual({ login: "streamer_tw", displayName: "Streamer_TW" });
    await twitch.source.disconnect();
    const kick = await connected({}, { platform: "kick" });
    expect(kick.source.account).toEqual({ login: "streamer_kk", displayName: "Streamer_KK" });
  });

  it("leaves the account out when Streamer.bot cannot tell, and still connects", async () => {
    // YouTube has a channel name but no login; donations have no account.
    for (const platform of ["youtube", "donations"] as const) {
      const t = await connected({}, { platform });
      expect(t.source.account).toBeUndefined();
      await t.source.disconnect();
    }
    const failed = await connected({ broadcaster: null });
    expect(failed.source.account).toBeUndefined();
    expect(failed.statuses.at(-1)?.[0]).toBe("connected");
    await failed.source.disconnect();
    const offline = await connected({ broadcaster: { platforms: {}, connected: [] } });
    expect(offline.source.account).toBeUndefined();
  });

  it("reports connected", async () => {
    const { statuses } = await connected();
    expect(statuses.map(([s]) => s)).toEqual(["connecting", "connected"]);
  });

  it("a wrong password is fatal: error status, no retry", async () => {
    const t = setup({}, { secrets: { get: async () => "wrong" } });
    cleanup = () => t.source.disconnect();
    await t.source.connect();
    await tick(20);
    expect(t.statuses.at(-1)?.[0]).toBe("error");
    expect(t.statuses.at(-1)?.[1]).toEqual({
      code: "source.wrongPassword",
      params: { service: "Streamer.bot" },
    });
    expect(FakeWS.sockets).toHaveLength(1);
  });

  it("a missing password when the server requires auth is fatal", async () => {
    const t = setup({}, { secrets: { get: async () => null } });
    cleanup = () => t.source.disconnect();
    await t.source.connect();
    expect(t.statuses.at(-1)).toEqual([
      "error",
      { code: "source.needsPassword", params: { service: "Streamer.bot" } },
    ]);
  });

  it("reconnects after the server drops the socket", async () => {
    const { ws, statuses } = await connected();
    ws().drop();
    expect(statuses.at(-1)?.[0]).toBe("reconnecting");
  });
});

describe("streamerbot source: data", () => {
  it("emits normalized chat and deletions", async () => {
    const { source, ws } = await connected();
    const messages: ChatMessage[] = [];
    const deletions: MessageDeletion[] = [];
    source.onMessage((m) => messages.push(m));
    source.onDelete?.((d) => deletions.push(d));
    ws().recv(chat());
    ws().recv({
      event: { source: "Twitch", type: "UserBanned" },
      data: { targetUser: { id: "200021", login: "viewer21", name: "Viewer21" } },
    });
    await tick();
    expect(messages).toMatchObject([{ id: "twitch:m1", text: "hello" }]);
    expect(messages[0]).not.toHaveProperty("raw");
    expect(deletions).toMatchObject([{ scope: "user", userId: "200021" }]);
  });

  it("attaches the raw payload in debug mode", async () => {
    const { source, ws } = await connected({}, { debug: true });
    const messages: ChatMessage[] = [];
    source.onMessage((m) => messages.push(m));
    ws().recv(chat());
    await tick();
    expect(messages[0]?.raw).toEqual(chat());
  });

  it("hands every event frame to the capture, unmapped ones without items (#206)", async () => {
    const calls: unknown[][] = [];
    const { ws } = await connected({}, { capture: (...a) => calls.push(a) });
    const hype = { event: { source: "Twitch", type: "HypeTrainStart" }, data: {} };
    ws().recv(chat());
    ws().recv(hype);
    ws().recv({ event: { source: "General", type: "Custom" }, data: {} });
    await tick();
    expect(calls).toEqual([
      [
        "twitch:streamerbot",
        "Twitch.ChatMessage",
        chat(),
        [expect.objectContaining({ id: "twitch:m1" })],
      ],
      ["twitch:streamerbot", "Twitch.HypeTrainStart", hype, undefined],
    ]);
  });
});

describe("streamerbot source: actions", () => {
  it("with auth and the pack, every Phase 1 action is enabled", async () => {
    const { source } = await connected();
    expect(source.capabilities).toMatchObject({
      readChat: true,
      sendMessage: true,
      replyMessage: true,
      deleteMessage: true,
      timeout: true,
      ban: true,
    });
    expect(source.unsupported?.sendMessage).toBeUndefined();
  });

  it("sends with SendMessage", async () => {
    const { source, sent } = await connected();
    await source.sendMessage?.("hi chat");
    expect(sent("SendMessage")).toEqual([
      expect.objectContaining({
        platform: "twitch",
        message: "hi chat",
        bot: false,
        internal: false,
      }),
    ]);
  });

  it("replies, deletes, times out and bans through the bridge action", async () => {
    const { source, sent, ws } = await connected();
    ws().recv(chat());
    await tick();
    await source.sendMessage?.("yes", "twitch:m1");
    await source.deleteMessage?.("twitch:m1");
    await source.timeout?.("200021", 600, "spam");
    await source.ban?.("200021");
    const calls = sent("DoAction");
    expect(calls.every((c) => c.action.name === BRIDGE_ACTION)).toBe(true);
    expect(calls.map((c) => c.args)).toMatchObject([
      { hd_op: "reply", hd_platform: "twitch", hd_message: "yes", hd_replyId: "m1" },
      { hd_op: "delete", hd_messageId: "m1" },
      { hd_op: "timeout", hd_user: "viewer21", hd_duration: "600", hd_reason: "spam" },
      { hd_op: "ban", hd_user: "viewer21", hd_reason: "" },
    ]);
    expect(sent("SendMessage")).toEqual([]);
  });

  it("rejects when the platform refuses the action", async () => {
    const { source } = await connected({ bridgeResult: { ok: false, error: "" } });
    await expect(source.deleteMessage?.("twitch:m1")).rejects.toThrow(/refused/);
  });

  it("rejects when the bridge never answers", async () => {
    const { source } = await connected({ bridgeResult: null });
    await expect(source.deleteMessage?.("twitch:m1")).rejects.toThrow(/HypeDesk Bridge/);
  });

  it("rejects moderation of a user it has not seen", async () => {
    const { source } = await connected();
    await expect(source.ban?.("999")).rejects.toThrow(/not seen/);
  });

  it("without the pack, reply and moderation are disabled with a reason", async () => {
    const { source } = await connected({ bridge: false });
    expect(source.capabilities).toMatchObject({
      sendMessage: true,
      replyMessage: false,
      deleteMessage: false,
      timeout: false,
      ban: false,
    });
    expect(source.unsupported?.ban).toEqual({
      code: "streamerbot.noBridge",
      params: { action: "HypeDesk Bridge" },
    });
    await expect(source.ban?.("200021")).rejects.toThrow(/HypeDesk Bridge/);
  });

  it("without WebSocket auth, sending is disabled with a reason", async () => {
    const { source, statuses } = await connected({ auth: false });
    expect(statuses.at(-1)?.[0]).toBe("connected");
    expect(source.capabilities.sendMessage).toBe(false);
    expect(source.unsupported?.sendMessage).toEqual({ code: "streamerbot.noAuth" });
  });

  it("before connecting, actions are disabled", () => {
    const { source } = setup();
    expect(source.capabilities.sendMessage).toBe(false);
    expect(source.unsupported?.sendMessage).toEqual({
      code: "source.notConnected",
      params: { service: "Streamer.bot" },
    });
  });

  it("rate-limits sends", async () => {
    const { source, sent } = await connected({}, { sendIntervalMs: 40 });
    const first = source.sendMessage?.("one");
    const second = source.sendMessage?.("two");
    await first;
    await tick(10);
    expect(sent("SendMessage")).toHaveLength(1);
    await second;
    expect(sent("SendMessage")).toHaveLength(2);
  });
});

describe("streamerbot source: kick", () => {
  const kickChat = {
    event: { source: "Kick", type: "ChatMessage" },
    timeStamp: "2026-12-01T18:30:00.000Z",
    data: {
      messageId: "k1",
      user: { id: "300021", login: "KViewer21", name: "KViewer21", type: "kick", role: 1 },
      text: "hello",
      parts: [{ type: "text", text: "hello" }],
    },
  };

  it("is its own instance with an explicit Kick subscription", async () => {
    const { source, sent } = await connected({}, { platform: "kick" });
    expect(source.id).toBe("kick:streamerbot");
    expect(source.platform).toBe("kick");
    const [sub] = sent("Subscribe");
    expect(Object.keys(sub.events).sort()).toEqual(["General", "Kick"]);
    expect(sub.events.Kick).toEqual(
      expect.arrayContaining(["ChatMessage", "Follow", "MassGiftSubscription", "KicksGifted"]),
    );
    expect(JSON.stringify(sub.events)).not.toContain("*");
  });

  it("emits Kick chat and acts on Kick through SendMessage and the bridge", async () => {
    const { source, sent, ws } = await connected({}, { platform: "kick" });
    const got: ChatMessage[] = [];
    source.onMessage(got.push.bind(got));
    ws().recv(kickChat);
    await tick();
    expect(got.map((m) => m.id)).toEqual(["kick:k1"]);
    await source.sendMessage?.("hi chat");
    await source.sendMessage?.("yes", "kick:k1");
    await source.ban?.("300021");
    expect(sent("SendMessage")).toEqual([expect.objectContaining({ platform: "kick" })]);
    expect(sent("DoAction").map((c) => c.args)).toMatchObject([
      { hd_op: "reply", hd_platform: "kick", hd_replyId: "k1" },
      { hd_op: "ban", hd_platform: "kick", hd_user: "kviewer21" },
    ]);
  });

  it("ignores a bridge result meant for another instance", async () => {
    const { source, sent, ws } = await connected({ bridgeResult: null }, { platform: "kick" });
    ws().recv(kickChat);
    await tick();
    const ban = source.ban?.("300021");
    await tick();
    const [call] = sent("DoAction");
    // The Twitch instance's ids must never match ours, even with the same counter and clock.
    expect(call.args.hd_id).toMatch(/^kick-/);
    await expect(ban).rejects.toThrow(/No answer/);
  });
});

describe("streamerbot source: youtube", () => {
  it("is its own instance with an explicit YouTube subscription and viewer count", async () => {
    const { source, sent } = await connected({}, { platform: "youtube" });
    expect(source.id).toBe("youtube:streamerbot");
    const [sub] = sent("Subscribe");
    expect(Object.keys(sub.events).sort()).toEqual(["General", "YouTube"]);
    expect(sub.events.YouTube).toEqual(
      expect.arrayContaining(["Message", "SuperChat", "NewSponsor", "MembershipGift"]),
    );
    expect(JSON.stringify(sub.events)).not.toContain("*");
    expect(source.capabilities).toMatchObject({ viewerCount: true, sendMessage: true });
  });

  it("emits viewer stats", async () => {
    const { source, ws } = await connected({}, { platform: "youtube" });
    const got: unknown[] = [];
    source.onStats(got.push.bind(got));
    ws().recv({
      event: { source: "YouTube", type: "StatisticsUpdated" },
      timeStamp: "2026-12-01T18:30:00.000Z",
      data: { concurrentViewers: 42 },
    });
    await tick();
    expect(got).toEqual([expect.objectContaining({ platform: "youtube", viewers: 42 })]);
  });

  it("refreshCapabilities re-reads GetActions without reconnecting (#191)", async () => {
    const { source, sent } = await connected({ bridge: false });
    expect(source.capabilities.deleteMessage).toBe(false);
    expect(source.unsupported?.deleteMessage?.code).toBe("streamerbot.noBridge");
    FakeWS.server.bridge = true;
    await source.refreshCapabilities?.();
    expect(source.capabilities).toMatchObject({ deleteMessage: true, timeout: true, ban: true });
    expect(sent("GetActions")).toHaveLength(2);
    expect(FakeWS.sockets).toHaveLength(1);
  });

  it("refreshCapabilities while disconnected changes nothing", async () => {
    const { source } = setup();
    await source.refreshCapabilities?.();
    expect(source.unsupported?.deleteMessage?.code).toBe("source.notConnected");
  });

  it("disables bridge actions: the pack has no YouTube calls yet", async () => {
    const { source } = await connected({}, { platform: "youtube" });
    for (const a of ["replyMessage", "deleteMessage", "timeout", "ban"] as const) {
      expect(source.capabilities[a]).toBe(false);
      expect(source.unsupported?.[a]?.code).toBe("streamerbot.noYoutubeBridge");
    }
    await expect(source.ban?.("UC1")).rejects.toThrow(/youtube/i);
  });
});

describe("streamerbot source: donations", () => {
  it("is its own instance subscribed to explicit donation events only", async () => {
    const { source, sent } = await connected({}, { platform: "donations" });
    expect(source.id).toBe("donations:streamerbot");
    expect(source.platform).toBe("donations");
    const [sub] = sent("Subscribe");
    expect(sub.events).toMatchObject({
      StreamElements: ["Tip"],
      Streamlabs: ["Donation", "CharityDonation"],
      Kofi: ["Donation"],
      TipeeeStream: ["Donation"],
    });
    expect(Object.keys(sub.events)).not.toEqual(
      expect.arrayContaining(["Twitch", "Kick", "YouTube"]),
    );
    expect(JSON.stringify(sub.events)).not.toContain("*");
  });

  it("reads events only: every other capability is off with a readable reason", async () => {
    const { source } = await connected({}, { platform: "donations" });
    const { readEvents, ...rest } = source.capabilities;
    expect(readEvents).toBe(true);
    for (const [k, on] of Object.entries(rest)) {
      expect(on, k).toBe(false);
      expect(source.unsupported?.[k as keyof typeof rest], k).toEqual({
        code: "streamerbot.donationsOnly",
      });
    }
    await expect(source.sendMessage?.("hi")).rejects.toThrow(/donation/i);
    await expect(source.ban?.("x")).rejects.toThrow(/donation/i);
  });

  it("emits donations as events", async () => {
    const { source, ws } = await connected({}, { platform: "donations" });
    const got: unknown[] = [];
    source.onEvent(got.push.bind(got));
    ws().recv({
      event: { source: "Kofi", type: "Donation" },
      timeStamp: "2026-12-01T18:30:00.000Z",
      data: { messageId: "k1", from: "Donor", amount: 3, currency: "USD", message: "ty" },
    });
    await tick();
    expect(got).toEqual([
      expect.objectContaining({ type: "donation", platform: "donations", amount: 3 }),
    ]);
  });
});
