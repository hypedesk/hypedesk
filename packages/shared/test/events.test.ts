// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  Capabilities,
  ChatMessage,
  ConnectionStatus,
  MessageDeletion,
  StreamEvent,
  UnifiedUser,
  ViewerStats,
} from "@hypedesk/shared";
import { describe, expect, test } from "vitest";

// Recorded Phase 0 fixtures: the schemas must hold the real payloads' values (BRIEF §4).
// biome-ignore lint/suspicious/noExplicitAny: raw upstream payloads are untyped
const fixture = (path: string): any => {
  const json = JSON.parse(readFileSync(join(import.meta.dirname, "../../../spikes", path), "utf8"));
  return Array.isArray(json) ? json[0] : json;
};

const noRoles = { broadcaster: false, mod: false, vip: false, subscriber: false };

describe("ChatMessage", () => {
  test("Twitch chat via Streamer.bot (recorded)", () => {
    const { data } = fixture("streamerbot/fixtures/recorded/Twitch.ChatMessage.json");
    const msg = ChatMessage.parse({
      id: `twitch:${data.messageId}`,
      platform: "twitch",
      sourceId: "twitch:streamerbot",
      user: {
        platform: "twitch",
        id: data.user.id,
        login: data.user.login,
        displayName: data.user.name,
        color: data.user.color,
        badges: data.user.badges.map((b: { name: string; imageUrl: string }) => ({
          id: b.name,
          imageUrl: b.imageUrl,
          label: b.name,
        })),
        roles: { broadcaster: true, mod: true, vip: false, subscriber: data.user.subscribed },
      },
      text: data.text,
      fragments: data.parts.map((p: { type: string; text: string; imageUrl: string }) =>
        p.type === "emote"
          ? { type: "emote", name: p.text, imageUrl: p.imageUrl, provider: "native" }
          : { type: "text", text: p.text },
      ),
      timestamp: Date.parse(data.meta.createdAt),
      isFirstMessage: data.meta.firstMessage,
      isHighlighted: data.meta.isHighlighted,
    });
    expect(msg.fragments[0]).toMatchObject({ type: "emote", provider: "native" });
  });

  test("Kick chat has no platform timestamp: receive time is a valid timestamp", () => {
    const rec = fixture("streamerbot/fixtures/recorded/Kick.ChatMessage.json");
    const { data } = rec;
    expect(data.meta?.createdAt).toBeUndefined();
    const msg = ChatMessage.parse({
      id: `kick:${data.messageId}`,
      platform: "kick",
      sourceId: "kick:streamerbot",
      user: {
        platform: "kick",
        id: data.user.id,
        login: data.user.login.toLowerCase(),
        displayName: data.user.name,
        avatarUrl: data.user.profilePicture,
        color: data.user.color,
        badges: data.user.badges.map((b: { id: string; name: string; imageUrl: string }) => ({
          id: b.id,
          imageUrl: b.imageUrl,
          label: b.name,
        })),
        roles: { broadcaster: true, mod: true, vip: false, subscriber: data.user.isSubscribed },
      },
      text: data.text,
      fragments: [
        { type: "text", text: data.text },
        { type: "mention", login: "someone" },
      ],
      timestamp: Date.parse(rec.timeStamp),
    });
    expect(msg.isFirstMessage).toBeUndefined();
  });

  test("rejects unknown platforms, fragments and emote providers", () => {
    const base = {
      id: "x:1",
      platform: "twitch",
      sourceId: "twitch:streamerbot",
      user: {
        platform: "twitch",
        id: "1",
        login: "a",
        displayName: "A",
        badges: [],
        roles: noRoles,
      },
      text: "hi",
      fragments: [],
      timestamp: 1,
    };
    expect(ChatMessage.safeParse(base).success).toBe(true);
    expect(ChatMessage.safeParse({ ...base, platform: "discord" }).success).toBe(false);
    expect(ChatMessage.safeParse({ ...base, fragments: [{ type: "gif" }] }).success).toBe(false);
    const emote = { type: "emote", name: "x", imageUrl: "https://x", provider: "7TVGlobal" };
    expect(ChatMessage.safeParse({ ...base, fragments: [emote] }).success).toBe(false);
  });
});

describe("StreamEvent", () => {
  test("Twitch gift sub carries the recipient (synthetic, #2)", () => {
    const { data } = fixture("streamerbot/fixtures/synthetic/Twitch.GiftSub.json");
    const toUser = (u: { id: string; login: string; name: string }) => ({
      platform: "twitch",
      id: u.id,
      login: u.login,
      displayName: u.name,
      badges: [],
      roles: noRoles,
    });
    const ev = StreamEvent.parse({
      id: `twitch:${data.messageId}`,
      platform: "twitch",
      sourceId: "twitch:streamerbot",
      type: "giftSub",
      user: toUser(data.user),
      recipient: toUser(data.recipient),
      amount: 1,
      timestamp: Date.parse(data.createdAt),
    });
    expect(ev.recipient?.login).toBe("viewer5");
  });

  test("TikTok gift (recorded): diamonds = diamondCount × repeatCount", () => {
    const { data } = fixture("tikfinity/fixtures/tiktok-direct/gift.json");
    const ev = StreamEvent.parse({
      id: `tiktok:${data.common.msgId}`,
      platform: "tiktok",
      sourceId: "tiktok:tikfinity",
      type: "tiktokGift",
      user: {
        platform: "tiktok",
        id: data.user.id,
        login: data.user.displayId,
        displayName: data.user.nickname,
        badges: [],
        roles: noRoles,
      },
      amount: data.gift.diamondCount * data.repeatCount,
      giftName: data.gift.name,
      timestamp: Number(data.common.createTime),
      raw: data,
    });
    expect(ev.amount).toBeGreaterThan(0);
  });

  test("anonymous gift has no user; unknown type is rejected", () => {
    const ev = {
      id: "x",
      platform: "kick",
      sourceId: "kick:streamerbot",
      type: "giftSub",
      timestamp: 1,
    };
    expect(StreamEvent.safeParse(ev).success).toBe(true);
    expect(StreamEvent.safeParse({ ...ev, type: "rewardRedemption" }).success).toBe(false);
  });
});

describe("MessageDeletion", () => {
  const base = { platform: "tiktok", sourceId: "tiktok:tikfinity", timestamp: 1 };

  test("TikTok imDelete (recorded) carries only user ids: scope 'user'", () => {
    const { data } = fixture("tikfinity/fixtures/tiktok-direct/imDelete.json");
    expect(data.deleteMsgIds).toEqual([]);
    const del = MessageDeletion.parse({
      scope: "user",
      userId: data.deleteUserIds[0],
      platform: "tiktok",
      sourceId: "tiktok:tikfinity",
      timestamp: Number(data.common.createTime),
    });
    expect(del).toMatchObject({ scope: "user", userId: data.deleteUserIds[0] });
  });

  test("one message: scope 'message'", () => {
    const del = { ...base, platform: "twitch", scope: "message", messageId: "twitch:abc" };
    expect(MessageDeletion.parse(del)).toEqual(del);
  });

  test("scope must match its id field", () => {
    expect(MessageDeletion.safeParse({ ...base, scope: "user", messageId: "x" }).success).toBe(
      false,
    );
    expect(MessageDeletion.safeParse({ ...base, scope: "message", userId: "x" }).success).toBe(
      false,
    );
    expect(MessageDeletion.safeParse({ ...base, messageId: "x" }).success).toBe(false);
  });
});

test("ViewerStats (recorded TikTok roomUser)", () => {
  const room = fixture("tikfinity/fixtures/tiktok-direct/roomUser.json").data;
  const stats = ViewerStats.parse({
    platform: "tiktok",
    viewers: Number(room.total),
    updatedAt: Number(room.common.createTime),
  });
  expect(stats.viewers).toBeGreaterThanOrEqual(0);
  expect(ViewerStats.safeParse({ ...stats, viewers: -1 }).success).toBe(false);
});

test("ViewerStats.startedAt is optional Unix ms", () => {
  const base = { platform: "twitch", viewers: 3, updatedAt: 2_000 };
  expect(ViewerStats.parse(base)).toEqual(base);
  expect(ViewerStats.parse({ ...base, startedAt: 1_000 }).startedAt).toBe(1_000);
  expect(ViewerStats.safeParse({ ...base, startedAt: -1 }).success).toBe(false);
  expect(ViewerStats.safeParse({ ...base, startedAt: 1.5 }).success).toBe(false);
});

test("Capabilities and ConnectionStatus", () => {
  const caps = {
    readChat: true,
    readEvents: true,
    viewerCount: false,
    sendMessage: true,
    replyMessage: false,
    deleteMessage: false,
    timeout: false,
    ban: false,
    updateStreamInfo: false,
    polls: false,
  };
  expect(Capabilities.parse(caps)).toEqual(caps);
  const { polls: _, ...missing } = caps;
  expect(Capabilities.safeParse(missing).success).toBe(false);
  expect(ConnectionStatus.options).toEqual([
    "disconnected",
    "connecting",
    "connected",
    "reconnecting",
    "error",
  ]);
  expect(UnifiedUser.safeParse({}).success).toBe(false);
});
