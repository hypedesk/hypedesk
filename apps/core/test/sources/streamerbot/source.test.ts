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
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BRIDGE_ACTION,
  BRIDGE_VERSION,
  createStreamerbotSource,
  type StreamerbotOptions,
} from "../../../src/sources/streamerbot/index.ts";
import { EVENTS } from "../../../src/sources/streamerbot/normalize.ts";

import { EXPECTED_AUTH, FakeWS, PASSWORD, type Server } from "./fake.ts";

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
  // The pack version check on connect (#60) is left out: tests name the calls they make.
  const sent = (request: string) =>
    ws().sent.filter((m) => m.request === request && m.args?.hd_op !== "version");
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
    expect(Object.keys(sub.events).sort()).toEqual(["General", "Twitch"]);
  });

  it.each(["twitch", "kick", "youtube", "donations"] as const)(
    "%s subscribes to an explicit list, never '*'",
    async (platform) => {
      const { sent } = await connected({}, { platform });
      const [sub] = sent("Subscribe");
      expect(JSON.stringify(sub.events)).not.toContain("*");
    },
  );

  it("subscribes YouTube to every YouTube event while a session is recorded (#264)", async () => {
    const capture = Object.assign(() => {}, { recording: () => true });
    const { sent } = await connected({}, { platform: "youtube", capture });
    const [sub] = sent("Subscribe");
    expect(sub.events.YouTube).toEqual(
      expect.arrayContaining([
        "Message",
        "SuperChat",
        "FirstWords",
        "MessageDeleted",
        "SuperSticker",
      ]),
    );
    expect(JSON.stringify(sub.events)).not.toContain("*");
    const off = Object.assign(() => {}, { recording: () => false });
    await cleanup?.();
    const plain = await connected({}, { platform: "youtube", capture: off });
    expect(plain.sent("Subscribe")[0].events.YouTube).not.toContain("FirstWords");
  });

  it("falls back to the mapped YouTube events when Streamer.bot refuses the full list (#264)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const capture = Object.assign(() => {}, { recording: () => true });
    const { sent, statuses } = await connected(
      { unknownEvent: "SevenTVEmoteAdded" },
      { platform: "youtube", capture },
    );
    const [all, mapped] = sent("Subscribe");
    expect(all.events.YouTube).toContain("SevenTVEmoteAdded");
    expect(mapped.events).toEqual({ YouTube: [...EVENTS.youtube.YouTube], General: ["Custom"] });
    expect(statuses.at(-1)?.[0]).toBe("connected");
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("records every parsed frame before filtering it (#264)", async () => {
    const frames: unknown[] = [];
    const capture = Object.assign(() => {}, {
      record: (_id: string, f: unknown) => frames.push(f),
    });
    const { ws } = await connected({}, { capture });
    const n = frames.length;
    ws().recv({ event: { source: "General", type: "Custom" }, data: { other: 1 } });
    await tick();
    expect(frames.length).toBe(n + 1);
    expect(JSON.stringify(frames)).not.toContain(PASSWORD);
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

  it("emits the channel's category and title (#311), not as an event", async () => {
    const { source, ws } = await connected();
    const infos: unknown[] = [];
    const events: unknown[] = [];
    source.onStreamInfo?.((i) => infos.push(i));
    source.onEvent((e) => events.push(e));
    ws().recv({
      event: { source: "Twitch", type: "StreamUpdate" },
      timeStamp: "2026-12-01T18:30:00.000Z",
      data: { status: "Any%", game: { id: "1", name: "Celeste" } },
    });
    await tick();
    expect(infos).toMatchObject([{ platform: "twitch", category: "Celeste", title: "Any%" }]);
    expect(events).toEqual([]);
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
    vi.useFakeTimers();
    try {
      const first = source.sendMessage?.("one");
      const second = source.sendMessage?.("two");
      await first;
      await vi.advanceTimersByTimeAsync(10);
      expect(sent("SendMessage")).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(40);
      await second;
      expect(sent("SendMessage")).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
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
    await source.updateStreamInfo?.({ title: "Kick run", category: "Just Chatting" });
    expect(
      sent("DoAction")
        .slice(2)
        .map((c) => c.args),
    ).toMatchObject([
      { hd_op: "setTitle", hd_platform: "kick", hd_title: "Kick run" },
      { hd_op: "setCategory", hd_platform: "kick", hd_category: "Just Chatting" },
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
    // A result meant for the Twitch instance (same counter and clock) is broadcast to every socket.
    ws().recv({
      event: { source: "General", type: "Custom" },
      data: { hypedesk: "result", id: call.args.hd_id.replace(/^kick-/, "twitch-"), ok: true },
    });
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

  it.each(["drops", "is disabled"])("viewers go to zero when the source %s (#512)", async (how) => {
    const { source, ws } = await connected({}, { platform: "youtube" });
    const got: { viewers: number }[] = [];
    source.onStats((s) => got.push(s));
    ws().recv({
      event: { source: "YouTube", type: "StatisticsUpdated" },
      timeStamp: "2026-12-01T18:30:00.000Z",
      data: { concurrentViewers: 42 },
    });
    await tick();
    if (how === "drops") ws().drop();
    else await source.disconnect();
    expect(got.map((s) => s.viewers)).toEqual([42, 0]);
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

  it("updates the title and category through the bridge (#60)", async () => {
    const { source, sent } = await connected();
    expect(source.capabilities.updateStreamInfo).toBe(true);
    await source.updateStreamInfo?.({ title: "New run", category: "Celeste" });
    await source.updateStreamInfo?.({ category: "Hades" });
    expect(sent("DoAction").map((c) => c.args)).toMatchObject([
      { hd_op: "setTitle", hd_platform: "twitch", hd_title: "New run" },
      { hd_op: "setCategory", hd_platform: "twitch", hd_category: "Celeste" },
      { hd_op: "setCategory", hd_category: "Hades" },
    ]);
  });

  it("an outdated pack keeps moderation but disables stream info, asking for a re-import (#60)", async () => {
    const { source } = await connected({ bridgeVersion: 1 });
    expect(source.capabilities).toMatchObject({ deleteMessage: true, updateStreamInfo: false });
    expect(source.unsupported?.updateStreamInfo).toEqual({
      code: "streamerbot.bridgeOutdated",
      params: { action: "HypeDesk Bridge" },
    });
    await expect(source.updateStreamInfo?.({ title: "x" })).rejects.toThrow(/import it again/);
    FakeWS.server.bridgeVersion = BRIDGE_VERSION;
    await source.refreshCapabilities?.();
    expect(source.capabilities.updateStreamInfo).toBe(true);
  });

  it("without the pack, stream info is disabled with the same reason as moderation (#60)", async () => {
    const { source } = await connected({ bridge: false });
    expect(source.capabilities.updateStreamInfo).toBe(false);
    expect(source.unsupported?.updateStreamInfo?.code).toBe("streamerbot.noBridge");
  });

  it("refreshCapabilities while disconnected changes nothing", async () => {
    const { source } = setup();
    await source.refreshCapabilities?.();
    expect(source.unsupported?.deleteMessage?.code).toBe("source.notConnected");
  });

  it("disables bridge actions: the pack has no YouTube calls yet", async () => {
    const { source } = await connected({}, { platform: "youtube" });
    for (const a of [
      "replyMessage",
      "deleteMessage",
      "timeout",
      "ban",
      "updateStreamInfo",
    ] as const) {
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
    for (const platform of ["Twitch", "Kick", "YouTube"])
      expect(Object.keys(sub.events)).not.toContain(platform);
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

describe("streamerbot source: polls (#61)", () => {
  it("subscribes to poll and prediction events and emits them as polls, not events", async () => {
    const { source, ws, sent } = await connected();
    expect(sent("Subscribe")[0].events.Twitch).toEqual(
      expect.arrayContaining(["PollUpdated", "PollTerminated", "PredictionLocked"]),
    );
    const polls: unknown[] = [];
    const events: unknown[] = [];
    source.onPoll?.((p) => polls.push(p));
    source.onEvent((e) => events.push(e));
    ws().recv({
      event: { source: "Twitch", type: "PredictionLocked" },
      timeStamp: "2026-12-01T18:30:00.000Z",
      data: { id: "q1", title: "Win?", outcomes: [] },
    });
    await tick();
    expect(polls).toMatchObject([{ kind: "prediction", id: "q1", status: "locked" }]);
    expect(events).toEqual([]);
  });

  it("runs each op through the pack, choices one per line", async () => {
    const { source, sent } = await connected();
    expect(source.capabilities.polls).toBe(true);
    await source.poll?.({
      op: "pollCreate",
      title: "Next?",
      choices: ["A", "B"],
      duration: 60,
      pointsPerVote: 10,
    });
    await source.poll?.({ op: "pollTerminate", id: "p1" });
    await source.poll?.({
      op: "predictionCreate",
      title: "Win?",
      choices: ["Y", "N"],
      duration: 30,
    });
    await source.poll?.({ op: "predictionResolve", id: "q1", winningId: "o1" });
    expect(sent("DoAction").map((c) => c.args)).toMatchObject([
      {
        hd_op: "pollCreate",
        hd_platform: "twitch",
        hd_title: "Next?",
        hd_choices: "A\nB",
        hd_duration: "60",
        hd_points: "10",
      },
      { hd_op: "pollTerminate", hd_pollId: "p1" },
      { hd_op: "predictionCreate", hd_choices: "Y\nN", hd_duration: "30", hd_points: "0" },
      { hd_op: "predictionResolve", hd_pollId: "q1", hd_winningId: "o1" },
    ]);
  });

  it("a refusal says why Twitch may refuse", async () => {
    const { source } = await connected({ bridgeResult: { ok: false } });
    await expect(source.poll?.({ op: "pollArchive", id: "p1" })).rejects.toMatchObject({
      msg: { code: "polls.refused" },
    });
  });

  it("an outdated pack disables polls, asking for a re-import", async () => {
    const { source } = await connected({ bridgeVersion: 2 });
    expect(source.capabilities.polls).toBe(false);
    expect(source.unsupported?.polls?.code).toBe("streamerbot.bridgeOutdated");
  });

  it("Kick has no polls", async () => {
    const { source } = await connected({}, { platform: "kick" });
    expect(source.capabilities.polls).toBe(false);
    expect(source.unsupported?.polls?.code).toBe("polls.twitchOnly");
  });
});

describe("streamerbot source: reliability (#512)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("a frame it cannot read is logged without its payload and captured unmapped; later frames work", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const calls: unknown[][] = [];
    const { source, ws } = await connected({}, { capture: (...a) => calls.push(a) });
    const messages: ChatMessage[] = [];
    source.onMessage((m) => messages.push(m));
    // Mapped, but the mapper cannot read it: no `data` at all.
    const bad = { event: { source: "Twitch", type: "ChatMessage" }, data: null };
    ws().recv(bad);
    ws().recv(chat());
    await tick();
    expect(calls[0]).toEqual(["twitch:streamerbot", "Twitch.ChatMessage", bad, undefined]);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0])).not.toContain("hello");
    expect(messages).toMatchObject([{ id: "twitch:m1" }]);
  });

  it("a non-JSON first frame fails the attempt, not the process", async () => {
    class Html extends FakeWS {
      override recv(m: Parameters<FakeWS["recv"]>[0]) {
        if (m.request === "Hello") queueMicrotask(() => this.onmessage?.({ data: "<html>" }));
        else super.recv(m);
      }
    }
    const t = setup({}, { WebSocket: Html as never });
    cleanup = () => t.source.disconnect();
    await t.source.connect();
    expect(t.statuses.map(([s]) => s)).not.toContain("connected");
    expect(t.statuses.at(-1)?.[0]).toBe("reconnecting");
  });

  it("a socket that closes before the handshake ends is not connected: it retries", async () => {
    const send = FakeWS.prototype.send;
    vi.spyOn(FakeWS.prototype, "send").mockImplementation(function (this: FakeWS, raw: string) {
      send.call(this, raw);
      if (JSON.parse(raw).request === "GetBroadcaster") this.drop();
    });
    const t = setup();
    cleanup = () => t.source.disconnect();
    await t.source.connect();
    expect(t.statuses.map(([s]) => s)).not.toContain("connected");
    expect(t.statuses.at(-1)?.[0]).toBe("reconnecting");
    expect(t.source.capabilities.readChat).toBe(true); // capabilities getter still answers
  });

  it.each(["closes", "never answers"])(
    "a socket that %s during Authenticate retries",
    async (how) => {
      const send = FakeWS.prototype.send;
      vi.spyOn(FakeWS.prototype, "send").mockImplementation(function (this: FakeWS, raw: string) {
        if (JSON.parse(raw).request !== "Authenticate") return send.call(this, raw);
        if (how === "closes") this.drop();
      });
      const t = setup();
      cleanup = () => t.source.disconnect();
      await t.source.connect();
      expect(t.statuses.at(-1)?.[0]).toBe("reconnecting");
    },
  );

  it("a late close of the old socket does not abort the new one's requests", async () => {
    const t = await connected({}, { actionTimeoutMs: 500 });
    vi.spyOn(FakeWS.prototype, "close").mockImplementation(function (this: FakeWS) {
      setTimeout(() => {
        this.closed = true;
        this.onclose?.({ code: 1000, reason: "" });
      }, 10);
    });
    await t.source.disconnect();
    FakeWS.server.bridgeResult = null; // the pack's version answer is injected by hand below
    const reconnect = t.source.connect();
    await tick(40); // the old socket has closed by now
    const version = t.ws().sent.find((m) => m.args?.hd_op === "version");
    t.ws().recv({
      event: { source: "General", type: "Custom" },
      data: { hypedesk: "result", id: version.args.hd_id, ok: true, version: BRIDGE_VERSION },
    });
    await reconnect;
    expect(t.source.capabilities.updateStreamInfo).toBe(true);
  });

  it("emits a deletion after a delete, timeout or ban succeeds", async () => {
    const { source, ws } = await connected();
    const got: MessageDeletion[] = [];
    source.onDelete?.((d) => got.push(d));
    ws().recv(chat());
    await tick();
    await source.deleteMessage?.("twitch:m1");
    await source.timeout?.("200021", 60);
    await source.ban?.("200021");
    expect(got).toMatchObject([
      {
        scope: "message",
        messageId: "twitch:m1",
        platform: "twitch",
        sourceId: "twitch:streamerbot",
      },
      { scope: "user", userId: "200021", platform: "twitch" },
      { scope: "user", userId: "200021", platform: "twitch" },
    ]);
    expect(typeof got[0]?.timestamp).toBe("number");
  });

  it("emits nothing when the platform refuses", async () => {
    const { source } = await connected({ bridgeResult: { ok: false, error: "" } });
    const got: MessageDeletion[] = [];
    source.onDelete?.((d) => got.push(d));
    await source.deleteMessage?.("twitch:m1").catch(() => {});
    expect(got).toEqual([]);
  });
});
