// SPDX-License-Identifier: AGPL-3.0-only
import type { Goal } from "@hypedesk/shared";
import { afterEach, beforeEach, expect, test } from "vitest";
import { goals } from "../../src/db/goals.ts";
import { type Db, openDb } from "../../src/db/index.ts";

let db: Db;
beforeEach(async () => {
  db = await openDb();
});
afterEach(() => db.destroy());

const goal = (id: string, current = 0): Goal => ({
  id,
  title: id,
  metric: "follows",
  target: 10,
  current,
  platforms: [],
  active: true,
});

test("put inserts in creation order, replaces in place, delete removes", async () => {
  const repo = goals(db);
  await repo.put(goal("b"));
  await repo.put(goal("a"));
  await repo.put(goal("b", 3));
  expect(await repo.list()).toEqual([goal("b", 3), goal("a")]);
  await repo.delete("b");
  expect(await repo.list()).toEqual([goal("a")]);
});
