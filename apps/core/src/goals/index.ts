// SPDX-License-Identifier: AGPL-3.0-only
// Goals (#310, BRIEF §6): counted from the bus, which already drops duplicate events and never replays,
// and stored in SQLite so the counts survive a restart. Every change hands the whole list to `onChange`.
import { randomUUID } from "node:crypto";
import { Goal, type GoalMetric, type StreamEvent } from "@hypedesk/shared";
import { sql } from "kysely";
import type { z } from "zod";
import type { Bus } from "../bus/index.ts";
import type { Db } from "../db/index.ts";

/** A new goal: everything but the id; platforms, current and active have defaults. */
export const GoalInput = Goal.omit({ id: true }).extend({
  platforms: Goal.shape.platforms.default([]),
  current: Goal.shape.current.default(0),
  active: Goal.shape.active.default(true),
});
export type GoalInput = z.input<typeof GoalInput>;
export const GoalPatch = Goal.omit({ id: true }).partial();
export type GoalPatch = z.input<typeof GoalPatch>;

const amount = (e: StreamEvent, fallback = 0) => e.amount ?? fallback;

/** How much an event adds to a goal of each metric (see `Goal.metric` in @hypedesk/shared). */
export function delta(metric: GoalMetric, e: StreamEvent): number {
  switch (metric) {
    case "follows":
      return e.type === "follow" ? 1 : 0;
    case "raids":
      return e.type === "raid" ? 1 : 0;
    case "subs":
      if (e.type === "sub" || e.type === "resub" || e.type === "membership") return 1;
      return e.type === "giftSub" || e.type === "giftMembership" ? amount(e, 1) : 0;
    case "gifts":
      if (e.type === "tiktokGift") return 1;
      return e.type === "giftSub" || e.type === "giftMembership" ? amount(e, 1) : 0;
    case "bits":
      return e.type === "cheer" ? amount(e) : 0;
    case "likes":
      return e.type === "like" ? amount(e) : 0;
    case "diamonds":
      return e.type === "tiktokGift" ? amount(e) : 0;
    case "kicks":
      return e.type === "kicksGift" ? amount(e) : 0;
    // ponytail: amounts are summed as sent, without currency conversion; convert when a streamer
    // takes donations in more than one currency.
    case "donations":
      return e.type === "donation" || e.type === "superChat" ? amount(e) : 0;
    case "manual":
      return 0;
  }
}

export interface Goals {
  /** In creation order. */
  list(): Goal[];
  /** Throws a ZodError on invalid input. */
  create(input: GoalInput): Promise<Goal>;
  /** `undefined` when there is no such goal. Throws a ZodError on invalid input. */
  update(id: string, patch: GoalPatch): Promise<Goal | undefined>;
  remove(id: string): Promise<boolean>;
  reset(id: string): Promise<Goal | undefined>;
  /** Adds `by` (negative to subtract); the value never goes below 0. */
  adjust(id: string, by: number): Promise<Goal | undefined>;
  /** Stops counting and waits for pending writes. */
  close(): Promise<void>;
}

export async function createGoals({
  bus,
  db,
  onChange = () => {},
}: {
  bus: Pick<Bus, "onEvent">;
  /** Without it, goals live in memory only. */
  db?: Db;
  onChange?: (goals: Goal[]) => void;
}): Promise<Goals> {
  const goals = new Map<string, Goal>();
  for (const row of db
    ? await db
        .selectFrom("goals")
        .select("data")
        .orderBy("created_at")
        .orderBy(sql`rowid`)
        .execute()
    : []) {
    const g = Goal.safeParse(JSON.parse(row.data));
    if (g.success) goals.set(g.data.id, g.data);
  }

  // One write at a time, in order, so a fast stream of likes can't store an older count last.
  let writes = Promise.resolve();
  const write = (job: (db: Db) => Promise<unknown>) => {
    const done = writes.then(() => db && job(db));
    // Counting from the bus isn't awaited: log a failed write instead of rejecting later ones.
    writes = done.then(
      () => {},
      (e) => console.error("Saving goals failed:", e),
    );
    return done;
  };
  const save = (g: Goal) =>
    write((db) =>
      db
        .insertInto("goals")
        .values({ id: g.id, data: JSON.stringify(g), created_at: Date.now() })
        .onConflict((oc) => oc.column("id").doUpdateSet({ data: JSON.stringify(g) }))
        .execute(),
    );

  const list = () => [...goals.values()];
  const changed = () => onChange(list());
  async function set(g: Goal) {
    goals.set(g.id, g);
    changed();
    await save(g);
    return g;
  }
  async function edit(id: string, next: (g: Goal) => Goal) {
    const g = goals.get(id);
    return g && set(Goal.parse(next(g)));
  }

  const off = bus.onEvent((e) => {
    let any = false;
    for (const g of goals.values()) {
      if (!g.active || (g.platforms.length && !g.platforms.includes(e.platform))) continue;
      const by = delta(g.metric, e);
      if (!by) continue;
      const next = { ...g, current: g.current + by };
      goals.set(g.id, next);
      void save(next);
      any = true;
    }
    if (any) changed();
  });

  return {
    list,
    create: async (input) => set(Goal.parse({ ...GoalInput.parse(input), id: randomUUID() })),
    update: (id, patch) => edit(id, (g) => ({ ...g, ...GoalPatch.parse(patch) })),
    reset: (id) => edit(id, (g) => ({ ...g, current: 0 })),
    adjust: (id, by) => edit(id, (g) => ({ ...g, current: Math.max(0, g.current + by) })),
    async remove(id) {
      if (!goals.delete(id)) return false;
      changed();
      await write((db) => db.deleteFrom("goals").where("id", "=", id).execute());
      return true;
    },
    async close() {
      off();
      await writes;
    },
  };
}
