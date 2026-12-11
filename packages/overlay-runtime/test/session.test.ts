// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { createSessionData, type StreamEvent } from "../src/index.ts";

let n = 0;
const ev = (e: Partial<StreamEvent>): StreamEvent => ({
  id: `e${++n}`,
  platform: "twitch",
  sourceId: "s",
  type: "follow",
  timestamp: n,
  ...e,
});
const who = (name: string, platform: StreamEvent["platform"] = "twitch") => ({
  platform,
  id: name,
  login: name,
  displayName: name,
  badges: [],
  roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
});

describe("session data", () => {
  it("counts totals per metric", () => {
    const s = createSessionData();
    for (const e of [
      ev({ type: "follow" }),
      ev({ type: "follow" }),
      ev({ type: "sub" }),
      ev({ type: "giftSub", amount: 5 }),
      ev({ type: "cheer", amount: 100 }),
      ev({ type: "tiktokGift", platform: "tiktok", amount: 30 }),
      ev({ type: "like", platform: "tiktok", amount: 15 }),
      ev({ type: "donation", amount: 2.5 }),
      ev({ type: "superChat", platform: "youtube", amount: 1 }),
      ev({ type: "kicksGift", platform: "kick", amount: 10 }),
      ev({ type: "raid", amount: 40 }),
      ev({ type: "share", platform: "tiktok" }),
    ])
      expect(s.event(e)).toBe(true);
    expect(s.data().totals).toEqual({
      follows: 2,
      subs: 6,
      bits: 100,
      likes: 15,
      diamonds: 30,
      gifts: 1,
      donations: 3.5,
      kicks: 10,
      raids: 1,
      shares: 1,
    });
  });

  it("ignores an event seen before", () => {
    const s = createSessionData();
    const e = ev({ type: "cheer", amount: 5 });
    s.event(e);
    expect(s.event({ ...e })).toBe(false);
    expect(s.data().totals.bits).toBe(5);
    expect(s.recents()).toHaveLength(1);
  });

  it("ranks the top supporter per metric, summed per user", () => {
    const s = createSessionData();
    s.event(ev({ type: "cheer", user: who("Ana"), amount: 50 }));
    s.event(ev({ type: "cheer", user: who("Bo"), amount: 80 }));
    s.event(ev({ type: "cheer", user: who("Ana"), amount: 40 }));
    s.event(ev({ type: "giftSub", user: who("Bo"), amount: 3 }));
    s.event(ev({ type: "tiktokGift", platform: "tiktok", user: who("Cy", "tiktok"), amount: 9 }));
    expect(s.data().top).toEqual({
      bits: { name: "Ana", platform: "twitch", amount: 90 },
      subs: { name: "Bo", platform: "twitch", amount: 3 },
      diamonds: { name: "Cy", platform: "tiktok", amount: 9 },
    });
  });

  it("keeps the newest events first, up to 25", () => {
    const s = createSessionData();
    const events = Array.from({ length: 30 }, () => ev({ type: "follow" }));
    for (const e of events) s.event(e);
    expect(s.recents()).toHaveLength(25);
    expect(s.recents()[0]).toEqual(events[29]);
  });

  it("keeps the latest viewers per platform, goals and stream info", () => {
    const s = createSessionData();
    s.stats({ platform: "twitch", viewers: 3, updatedAt: 1 });
    s.stats({ platform: "twitch", viewers: 7, updatedAt: 2 });
    s.goals([]);
    s.streamInfo({ mainPlatform: "kick", platforms: {} });
    expect(s.data()).toMatchObject({
      viewers: { twitch: { viewers: 7 } },
      goals: [],
      streamInfo: { mainPlatform: "kick", platforms: {} },
    });
  });
});
