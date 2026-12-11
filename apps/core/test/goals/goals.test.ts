// SPDX-License-Identifier: AGPL-3.0-only
// Goals (#310): counted from the deduplicated bus. Events come from the recorded/synthetic source fixtures
// (docs/fixtures.md), so a goal counts what the real normalizers emit.
import { fileURLToPath } from "node:url";
import type { DataSource, Goal, GoalMetric, StreamEvent } from "@hypedesk/shared";
import { loadFixtures, type Normalize } from "@hypedesk/shared/testing";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { type Bus, createBus } from "../../src/bus/index.ts";
import { type Db, openDb } from "../../src/db/index.ts";
import { createGoals, type Goals } from "../../src/goals/index.ts";
import { normalize as streamerbot } from "../../src/sources/streamerbot/normalize.ts";
import { normalize as tikfinity } from "../../src/sources/tikfinity/normalize.ts";

const fixtureEvents = (dir: string, normalize: Normalize) =>
  loadFixtures(fileURLToPath(new URL(`../sources/${dir}/fixtures`, import.meta.url)))
    .flatMap((f) => [normalize(f.payload) ?? []].flat())
    .filter((x): x is StreamEvent => "type" in x && "sourceId" in x && !("text" in x));

// Every fixture event, `.eventsub`/`.webhook` variants included: they share the event id, so the bus
// drops the copies and each event counts once.
const EVENTS = [
  ...fixtureEvents("streamerbot", streamerbot),
  ...fixtureEvents("tikfinity", (p) => tikfinity(p, 0)),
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
      follows: 3, // Twitch, Kick, TikTok
      subs: 20, // sub + resub + gift subs 1 and 3 (Kick), 1 and 5 (Twitch), membership + 5 gifted (YouTube)
      bits: 100,
      likes: 15,
      diamonds: 6, // TikTok gifts of 5 and 1
      gifts: 17, // gift subs 4 (Kick) + 6 (Twitch), 5 gifted memberships, 2 TikTok gifts
      donations: 74.25, // 69.25 from 8 donation services + a 5 Super Chat
      kicks: 100,
      raids: 1, // one raid, whatever its viewers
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
    const subs = await add("subs", ["twitch", "kick"]);
    const donations = await add("donations", ["youtube"]);
    const follows = await add("follows", ["tiktok"]);
    for (const e of EVENTS) push(e);
    expect(current(subs.id)).toBe(14);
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
    const share = EVENTS.find((e) => e.type === "share") as StreamEvent;
    push(share);
    expect(changes).toEqual([]);
    push(EVENTS.find((e) => e.type === "follow") as StreamEvent);
    expect(changes).toHaveLength(1);
    expect(changes[0]?.[0]).toMatchObject({ metric: "follows", current: 1 });
  });
});

describe("editing and storage (#310)", () => {
  test("create fills the defaults and validates", async () => {
    expect(await add("likes")).toEqual({
      id: expect.any(String),
      title: "likes",
      metric: "likes",
      platforms: [],
      target: 1000,
      current: 0,
      active: true,
    });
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
