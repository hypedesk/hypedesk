// SPDX-License-Identifier: MIT
// The listener mapping against the normalized output of recorded source payloads. The fixtures are
// copies of apps/core/test/sources/*/fixtures/__snapshots__ (this package must not reach into the
// AGPL core); stats-only ones are left out.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  type Alert,
  type ChatMessage,
  type Frame,
  type MessageDeletion,
  type StreamEvent,
  toListeners,
} from "../src/index.ts";

const fixtures = join(import.meta.dirname, "fixtures");

// Test-only: the core sends tagged frames; the fixtures hold the untagged unified items.
const frameOf = (item: Record<string, unknown>): Frame => {
  if ("scope" in item) return { type: "delete", data: item as MessageDeletion };
  if ("fragments" in item) return { type: "message", data: item as ChatMessage };
  return { type: "event", data: item as StreamEvent };
};

describe("recorded fixtures", () => {
  for (const source of ["streamerbot", "tikfinity"]) {
    for (const name of readdirSync(join(fixtures, source)).filter((f) => f.endsWith(".json"))) {
      it(`${source}/${name}`, async () => {
        const items = JSON.parse(readFileSync(join(fixtures, source, name), "utf8"));
        const out = items.flatMap((item: Record<string, unknown>) => toListeners(frameOf(item)));
        expect(out.length).toBeGreaterThan(0);
        await expect(`${JSON.stringify(out, null, 2)}\n`).toMatchFileSnapshot(
          join(fixtures, "__snapshots__", source, name),
        );
      });
    }
  }
});

const user = (name: string) => ({
  platform: "twitch" as const,
  id: name,
  login: name.toLowerCase(),
  displayName: name,
  badges: [],
  roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
});
const event = (e: Partial<StreamEvent>): StreamEvent => ({
  id: "twitch:1",
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  type: "follow",
  timestamp: 1,
  ...e,
});

describe("toListeners", () => {
  it("sends the conventional listener and hypedesk:event for an event", () => {
    const e = event({ type: "follow", user: user("Ana") });
    expect(toListeners({ type: "event", data: e })).toEqual([
      { listener: "follower-latest", event: { platform: "twitch", name: "Ana" } },
      { listener: "hypedesk:event", event: e },
    ]);
  });

  it("maps each event type to its conventional listener", () => {
    const listener = (type: StreamEvent["type"]) =>
      toListeners({ type: "event", data: event({ type, user: user("A"), amount: 1 }) })
        .map((l) => l.listener)
        .filter((l) => l !== "hypedesk:event");
    expect(listener("sub")).toEqual(["subscriber-latest"]);
    expect(listener("resub")).toEqual(["subscriber-latest"]);
    expect(listener("membership")).toEqual(["subscriber-latest"]);
    expect(listener("giftSub")).toEqual(["subscriber-latest"]);
    expect(listener("giftMembership")).toEqual(["subscriber-latest"]);
    expect(listener("cheer")).toEqual(["cheer-latest"]);
    expect(listener("donation")).toEqual(["tip-latest"]);
    expect(listener("superChat")).toEqual(["tip-latest"]);
    expect(listener("raid")).toEqual(["raid-latest"]);
    expect(listener("kicksGift")).toEqual(["kicks-latest"]);
    // No convention covers these: hypedesk:event only.
    for (const t of ["tiktokGift", "like", "share", "redemption"] as const)
      expect(listener(t)).toEqual([]);
  });

  it("names the recipient of a single gift and the gifter of a bulk gift", () => {
    const single = toListeners({
      type: "event",
      data: event({ type: "giftSub", user: user("Gifter"), recipient: user("Lucky"), amount: 1 }),
    })[0];
    expect(single?.event).toEqual({
      platform: "twitch",
      name: "Lucky",
      amount: 1,
      gifted: true,
      bulkGifted: false,
      sender: "Gifter",
    });
    const bulk = toListeners({
      type: "event",
      data: event({ type: "giftSub", user: user("Gifter"), amount: 5 }),
    })[0];
    expect(bulk?.event).toMatchObject({ name: "Gifter", amount: 5, bulkGifted: true });
  });

  it("gives an anonymous gift an empty name", () => {
    const out = toListeners({ type: "event", data: event({ type: "giftSub", amount: 3 }) })[0];
    expect(out?.event).toMatchObject({ name: "", amount: 3, gifted: true, bulkGifted: true });
  });

  it("maps deletions by scope", () => {
    const base = { platform: "twitch" as const, sourceId: "s", timestamp: 1 };
    expect(
      toListeners({ type: "delete", data: { ...base, scope: "message", messageId: "twitch:m" } }),
    ).toEqual([{ listener: "delete-message", event: { msgId: "twitch:m" } }]);
    expect(toListeners({ type: "delete", data: { ...base, scope: "user", userId: "42" } })).toEqual(
      [{ listener: "delete-messages", event: { userId: "42" } }],
    );
  });

  it("sends the queue's alert as hypedesk:alert", () => {
    const alert: Alert = { id: "a1", event: event({ user: user("Ana") }) };
    expect(toListeners({ type: "alert", data: alert })).toEqual([
      { listener: "hypedesk:alert", event: alert },
    ]);
  });

  it("maps the widget frames to their listeners", () => {
    expect(toListeners({ type: "skip" })).toEqual([{ listener: "event:skip", event: {} }]);
    expect(toListeners({ type: "settings", data: { fieldData: { a: 1 } } })).toEqual([
      { listener: "hypedesk:settings", event: { fieldData: { a: 1 } } },
    ]);
    expect(toListeners({ type: "button", data: { field: "reset", value: "x" } })).toEqual([
      { listener: "widget-button", event: { field: "reset", value: "x" } },
    ]);
    expect(toListeners({ type: "kvstore", data: { key: "k", value: 2 } })).toEqual([
      { listener: "kvstore:update", event: { data: { key: "k", value: 2 } } },
    ]);
    expect(toListeners({ type: "goals", data: [] })).toEqual([
      { listener: "hypedesk:goals", event: [] },
    ]);
    expect(
      toListeners({ type: "streamInfo", data: { mainPlatform: "twitch", platforms: {} } }),
    ).toEqual([
      { listener: "hypedesk:streamInfo", event: { mainPlatform: "twitch", platforms: {} } },
    ]);
  });
});
