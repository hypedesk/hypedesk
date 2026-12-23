// SPDX-License-Identifier: AGPL-3.0-only
// The TikFinity source against a fake WebSocket: connection hygiene and like aggregation (BRIEF §4 → "TikTok rules").
import type { ChatMessage, ConnectionStatus, StreamEvent, ViewerStats } from "@hypedesk/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Capture } from "../../../src/sources/capture.ts";
import { createTikfinitySource } from "../../../src/sources/tikfinity/index.ts";

class FakeWS {
  static sockets: FakeWS[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeWS.sockets.push(this);
    queueMicrotask(() => this.onopen?.());
  }
  send() {}
  close() {
    this.onclose?.({ code: 1000, reason: "" });
  }
  push(event: string, data: object) {
    this.onmessage?.({ data: JSON.stringify({ event, data }) });
  }
}

const T0 = 1_800_000_000_000;
const who = (n: number) => ({ userId: String(n), uniqueId: `v${n}`, nickname: `V${n}` });

function setup(capture?: Capture) {
  const src = createTikfinitySource({ WebSocket: FakeWS, likeWindowMs: 30_000, capture });
  const got = {
    chat: [] as ChatMessage[],
    events: [] as StreamEvent[],
    stats: [] as ViewerStats[],
  };
  const statuses: ConnectionStatus[] = [];
  src.onMessage((m) => got.chat.push(m));
  src.onEvent((e) => got.events.push(e));
  src.onStats((s) => got.stats.push(s));
  src.onStatus((s) => statuses.push(s));
  return { src, got, statuses, ws: () => FakeWS.sockets.at(-1) as FakeWS };
}

beforeEach(() => {
  FakeWS.sockets = [];
  vi.useFakeTimers({ now: T0 });
});
afterEach(() => vi.useRealTimers());

describe("createTikfinitySource", () => {
  it("captures stickers and chats with emotes unmapped, since their shape is unverified (#263)", async () => {
    const calls: unknown[][] = [];
    const { src, ws } = setup((...a) => calls.push(a));
    await src.connect();
    const sticker = { ...who(1), msgId: "1", emoteId: "e", emoteImageUrl: "https://x/e" };
    const plain = { ...who(2), msgId: "2", comment: "a", emotes: [] };
    const emotes = { ...who(3), msgId: "3", comment: "b", emotes: [{ emoteId: "e" }] };
    ws().push("emote", sticker);
    ws().push("chat", plain);
    ws().push("chat", emotes);
    expect(calls).toEqual([
      ["tiktok:tikfinity", "emote", { event: "emote", data: sticker }, undefined],
      [
        "tiktok:tikfinity",
        "chat",
        { event: "chat", data: plain },
        [expect.objectContaining({ text: "a" })],
      ],
      ["tiktok:tikfinity", "chat.emotes", { event: "chat", data: emotes }, undefined],
    ]);
  });

  it("connects to TikFinity's loopback endpoint as tiktok:tikfinity", async () => {
    const { src, statuses, ws } = setup();
    await src.connect();
    expect(ws().url).toBe("ws://127.0.0.1:21213/");
    expect(statuses).toEqual(["connecting", "connected"]);
    expect(src.id).toBe("tiktok:tikfinity");
    expect(src.kind).toBe("tikfinity");
  });

  it("reads chat, events and viewers; sending and moderation are off with a reason", () => {
    const { src } = setup();
    expect(src.capabilities).toMatchObject({
      readChat: true,
      readEvents: true,
      viewerCount: true,
      sendMessage: false,
      deleteMessage: false,
      timeout: false,
      ban: false,
    });
    for (const k of ["sendMessage", "replyMessage", "deleteMessage", "timeout", "ban"] as const)
      expect(src.unsupported?.[k]?.code).toMatch(/^(tikfinity\.noSend|tiktok\.noModeration)$/);
    expect(src.unsupported?.ban).toEqual({ code: "tiktok.noModeration" });
    expect(src.unsupported?.polls).toEqual({
      code: "source.notYet",
      params: { service: "TikFinity" },
    });
    expect(src.sendMessage).toBeUndefined();
  });

  it("drops the initial replay and duplicate msgIds", async () => {
    const { src, got, ws } = setup();
    await src.connect();
    ws().push("chat", { ...who(1), comment: "old", msgId: "1", createTime: String(T0 - 60_000) });
    ws().push("chat", { ...who(1), comment: "new", msgId: "2", createTime: String(T0 + 500) });
    ws().push("chat", { ...who(1), comment: "new", msgId: "2", createTime: String(T0 + 500) });
    expect(got.chat.map((m) => m.text)).toEqual(["new"]);
  });

  it("records every parsed frame, replays and duplicates included (#264)", async () => {
    const frames: unknown[] = [];
    const capture = Object.assign(() => {}, {
      record: (_id: string, f: unknown) => frames.push(f),
    });
    const src = createTikfinitySource({ WebSocket: FakeWS, likeWindowMs: 30_000, capture });
    await src.connect();
    const ws = FakeWS.sockets.at(-1) as FakeWS;
    ws.push("chat", { ...who(1), comment: "old", msgId: "1", createTime: String(T0 - 60_000) });
    ws.push("chat", { ...who(1), comment: "new", msgId: "2", createTime: String(T0 + 500) });
    ws.push("chat", { ...who(1), comment: "new", msgId: "2", createTime: String(T0 + 500) });
    ws.push("liveStatusChange", { isLive: true });
    expect(frames).toHaveLength(4);
    await src.disconnect();
  });

  it("aggregates likes per user per window", async () => {
    const { src, got, ws } = setup();
    await src.connect();
    ws().push("like", { ...who(1), likeCount: 5, msgId: "10", createTime: String(T0) });
    ws().push("like", { ...who(2), likeCount: 1, msgId: "11", createTime: String(T0) });
    ws().push("like", { ...who(1), likeCount: 7, msgId: "12", createTime: String(T0) });
    expect(got.events).toEqual([]);
    vi.advanceTimersByTime(30_000);
    expect(got.events.map((e) => [e.user?.login, e.amount, e.id])).toEqual([
      ["v1", 12, "tiktok:10"],
      ["v2", 1, "tiktok:11"],
    ]);
  });

  it("emits gifts at the end of a streak only", async () => {
    const { src, got, ws } = setup();
    await src.connect();
    const g = { ...who(1), giftType: 1, diamondCount: 1, giftName: "Rose", createTime: String(T0) };
    ws().push("gift", { ...g, repeatCount: 1, repeatEnd: false, msgId: "20" });
    ws().push("gift", { ...g, repeatCount: 3, repeatEnd: true, msgId: "21" });
    expect(got.events.map((e) => [e.type, e.amount])).toEqual([["tiktokGift", 3]]);
  });

  it("maps viewers and liveStatusChange to ViewerStats with the stream start", async () => {
    const { src, got, ws } = setup();
    await src.connect();
    ws().push("liveStatusChange", { isLive: true });
    ws().push("roomUser", { viewerCount: 42 });
    ws().push("liveStatusChange", { isLive: false });
    expect(got.stats).toEqual([
      { platform: "tiktok", viewers: 0, updatedAt: T0, startedAt: T0 },
      { platform: "tiktok", viewers: 42, updatedAt: T0, startedAt: T0 },
      { platform: "tiktok", viewers: 0, updatedAt: T0 },
    ]);
  });

  it.each(["is disabled", "drops"])(
    "a source that %s stops reporting viewers and uptime (#512)",
    async (how) => {
      const { src, got, ws } = setup();
      await src.connect();
      ws().push("liveStatusChange", { isLive: true });
      ws().push("roomUser", { viewerCount: 42 });
      got.stats.length = 0;
      if (how === "drops") ws().onclose?.({ code: 1006, reason: "" });
      else await src.disconnect();
      expect(got.stats).toEqual([{ platform: "tiktok", viewers: 0, updatedAt: T0 }]);
      await src.disconnect();
    },
  );

  it("reconnects after the connection drops, waiting at least 2 s", async () => {
    const { src, statuses, ws } = setup();
    await src.connect();
    ws().onclose?.({ code: 1006, reason: "" });
    expect(statuses.at(-1)).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(1_999);
    expect(FakeWS.sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(FakeWS.sockets).toHaveLength(2);
    expect(statuses.at(-1)).toBe("connected");
  });
});
