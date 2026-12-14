// SPDX-License-Identifier: AGPL-3.0-only
import { neutral } from "@hypedesk/theme-kit";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type Db, openDb } from "../../src/db/index.ts";
import { themes } from "../../src/db/themes.ts";

let db: Db;
beforeEach(async () => {
  db = await openDb();
});
afterEach(() => db.destroy());

test("put installs or replaces a theme, has and list see it", async () => {
  const repo = themes(db);
  expect(await repo.has("mine")).toBe(false);
  const manifest = JSON.stringify(neutral);
  await repo.put({ id: "mine", version: "v1", manifest });
  await repo.put({ id: "mine", version: "v2", manifest });
  expect(await repo.has("mine")).toBe(true);
  expect(await repo.list()).toEqual([{ id: "mine", theme: neutral }]);
  expect((await db.selectFrom("installed_themes").select("version").execute())[0]?.version).toBe(
    "v2",
  );
});

test("active id round-trips through settings", async () => {
  const repo = themes(db);
  expect(await repo.active()).toBeUndefined();
  await repo.setActive("mine");
  expect(await repo.active()).toBe("mine");
});
