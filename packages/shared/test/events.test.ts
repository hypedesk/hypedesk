// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ChatMessage, MessageDeletion, StreamEvent, ViewerStats } from "@hypedesk/shared";
import { describe, expect, test } from "vitest";

// Recorded Phase 0 fixtures: the schemas must hold the real payloads' values (BRIEF §4).
// biome-ignore lint/suspicious/noExplicitAny: raw upstream payloads are untyped
const fixture = (path: string): any => {
  const json = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", path), "utf8"));
  return Array.isArray(json) ? json[0] : json;
};

const noRoles = { broadcaster: false, mod: false, vip: false, subscriber: false };

describe("ChatMessage", () => {
  test("Twitch chat via Streamer.bot (recorded)", () => {
    const { data } = fixture("streamerbot/Twitch.ChatMessage.json");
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
    const rec = fixture("streamerbot/Kick.ChatMessage.json");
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
});

describe("StreamEvent", () => {
  test("TikTok gift (recorded): diamonds = diamondCount × repeatCount", () => {
    const { data } = fixture("tiktok-direct/gift.json");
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
});

describe("MessageDeletion", () => {
  test("TikTok imDelete (recorded) carries only user ids: scope 'user'", () => {
    const { data } = fixture("tiktok-direct/imDelete.json");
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
});

test("ViewerStats (recorded TikTok roomUser)", () => {
  const room = fixture("tiktok-direct/roomUser.json").data;
  const stats = ViewerStats.parse({
    platform: "tiktok",
    viewers: Number(room.total),
    updatedAt: Number(room.common.createTime),
  });
  expect(stats.viewers).toBeGreaterThanOrEqual(0);
});
