// SPDX-License-Identifier: AGPL-3.0-only
// Goals (#310): counted from the deduplicated bus. The events are a few named source fixtures
// (docs/fixtures.md), so a goal counts what the real normalizers emit.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { DataSource, Goal, GoalMetric, StreamEvent } from "@hypedesk/shared";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { type Bus, createBus } from "../../src/bus/index.ts";
import { type Db, openDb } from "../../src/db/index.ts";
import { createGoals, type Goals } from "../../src/goals/index.ts";
import { normalize as streamerbot } from "../../src/sources/streamerbot/normalize.ts";
import { normalize as tikfinity } from "../../src/sources/tikfinity/normalize.ts";

const fixture = (path: string) =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`../sources/${path}.json`, import.meta.url)), "utf8"),
  );
const sb = (name: string) => streamerbot(fixture(`streamerbot/fixtures/${name}`)) as StreamEvent[];
const tt = (name: string) => tikfinity(fixture(`tikfinity/fixtures/${name}`), 0) as StreamEvent[];

const FOLLOWS = [...sb("Twitch.Follow"), ...sb("Kick.Follow"), ...tt("follow")];
const TWITCH_SUB = sb("Twitch.Sub"); // 1 sub
const KICK_SUB = sb("Kick.Subscription"); // 1 sub
const GIFT_BOMB = sb("Twitch.GiftBomb"); // 5 gift subs
const EVENTS = [
  ...FOLLOWS,
  ...TWITCH_SUB,
  ...KICK_SUB,
  ...GIFT_BOMB,
  ...sb("Twitch.Cheer"), // 100 bits
  ...sb("Kick.KicksGifted"), // 100 kicks
  ...sb("Twitch.Raid"), // 42 viewers, counts as 1 raid
  ...sb("Streamlabs.Donation"), // 10
  ...sb("YouTube.SuperChat"), // 5
  ...tt("like"), // 15 likes
  ...tt("gift"), // 5 diamonds, 1 gift
  ...tt("share"), // counts toward nothing
];

/** A bus with one fake source per platform; `push` emits an event through it. */
function fakeBus() {
  const bus = createBus();
  const emit = new Map<string, (e: StreamEvent) => void>();
  const push = (e: StreamEvent) => {
    if (!emit.has(e.platform))
      bus.addSource({
        id: `${e.platform}:fake`,
        platform: e.platform,
        onMessage: () => () => {},
        onStats: () => () => {},
        onEvent: (cb: (e: StreamEvent) => void) => {
          emit.set(e.platform, cb);
          return () => {};
        },
      } as unknown as DataSource);
    emit.get(e.platform)?.(e);
  };
  return { bus, push };
}

let db: Db;
let bus: Bus;
let push: (e: StreamEvent) => void;
let goals: Goals;
let changes: Goal[][];

const start = async () => {
  changes = [];
  goals = await createGoals({ bus, db, onChange: (g) => changes.push(g) });
};
beforeEach(async () => {
  db = await openDb();
  ({ bus, push } = fakeBus());
  await start();
});
afterEach(async () => {
  await goals.close();
  await db.destroy();
});

const add = (metric: GoalMetric, platforms: Goal["platforms"] = []) =>
  goals.create({ title: metric, metric, platforms, target: 1000 });
const current = (id: string) => goals.list().find((g) => g.id === id)?.current;

describe("counting (#310)", () => {
  test("each metric counts the fixture events once, across platforms", async () => {
    const metrics: Record<GoalMetric, number> = {
      follows: 3,
      subs: 7, // 2 subs + 5 gifted
      bits: 100,
      likes: 15,
      diamonds: 5,
      gifts: 6, // 5 gifted subs + 1 TikTok gift
      donations: 15, // a donation and a Super Chat
      kicks: 100,
      raids: 1,
      manual: 0,
    };
    const ids = Object.fromEntries(
      await Promise.all(
        Object.keys(metrics).map(async (m) => [m, (await add(m as GoalMetric)).id]),
      ),
    );
    for (const e of EVENTS) push(e);
    for (const [m, n] of Object.entries(metrics)) expect([m, current(ids[m])]).toEqual([m, n]);
  });

  test("the platform filter keeps other platforms' events out", async () => {
    const subs = await add("subs", ["kick"]);
    const donations = await add("donations", ["youtube"]);
    const follows = await add("follows", ["tiktok"]);
    for (const e of EVENTS) push(e);
    expect(current(subs.id)).toBe(1);
    expect(current(donations.id)).toBe(5); // only the Super Chat
    expect(current(follows.id)).toBe(1);
  });

  test("inactive goals don't count; a goal keeps counting past its target", async () => {
    const off = await goals.create({ title: "Off", metric: "bits", target: 50, active: false });
    const on = await goals.create({ title: "On", metric: "bits", target: 50 });
    for (const e of EVENTS) push(e);
    expect(current(off.id)).toBe(0);
    expect(current(on.id)).toBe(100);
  });

  test("each count broadcasts the whole list; unrelated events don't", async () => {
    await add("follows");
    changes.length = 0;
    push(tt("share")[0] as StreamEvent);
    expect(changes).toEqual([]);
    push(FOLLOWS[0] as StreamEvent);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.[0]).toMatchObject({ metric: "follows", current: 1 });
  });
});

describe("editing and storage (#310)", () => {
  test("create validates", async () => {
    expect(await add("likes")).toMatchObject({ current: 0, active: true });
    await expect(goals.create({ title: "", metric: "likes", target: 10 })).rejects.toThrow();
    await expect(goals.create({ title: "x", metric: "likes", target: 0 })).rejects.toThrow();
  });

  test("update, adjust (never below 0), reset and remove", async () => {
    const g = await add("manual");
    expect(await goals.update(g.id, { title: "Push-ups", target: 50 })).toMatchObject({
      title: "Push-ups",
      target: 50,
      metric: "manual",
    });
    expect((await goals.adjust(g.id, 7))?.current).toBe(7);
    expect((await goals.adjust(g.id, -10))?.current).toBe(0);
    await goals.adjust(g.id, 3);
    expect((await goals.reset(g.id))?.current).toBe(0);
    await expect(goals.update(g.id, { target: -1 })).rejects.toThrow();
    expect(await goals.remove(g.id)).toBe(true);
    expect(await goals.remove(g.id)).toBe(false);
    expect(await goals.update("nope", { title: "x" })).toBeUndefined();
    expect(await goals.adjust("nope", 1)).toBeUndefined();
    expect(goals.list()).toEqual([]);
  });

  test("goals and their counts survive a restart, in creation order", async () => {
    const a = await add("follows");
    const b = await add("bits", ["twitch"]);
    for (const e of EVENTS) push(e);
    const before = goals.list();
    await goals.close();
    await start();
    expect(goals.list()).toEqual(before);
    expect(goals.list().map((g) => g.id)).toEqual([a.id, b.id]);
    expect(current(b.id)).toBe(100);
  });
});
