// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { afterEach, describe, expect, test } from "vitest";
import { openDb, settings } from "../../src/db/index.ts";
import { SECRET_NAMES } from "../../src/secrets/index.ts";

const dirs: string[] = [];
const tempFile = () => {
  const dir = mkdtempSync(join(tmpdir(), "hypedesk-db-"));
  dirs.push(dir);
  return join(dir, "hypedesk.db");
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("openDb", () => {
  test("migrates an empty database to every table", async () => {
    const db = await openDb(":memory:");
    const { rows } = await sql<{ name: string }>`
      select name from sqlite_master where type = 'table' and name not like 'kysely_%'
      and name not like 'sqlite_%' order by name`.execute(db);
    expect(rows.map((r) => r.name)).toEqual([
      "goals",
      "installed_themes",
      "layouts",
      "sessions",
      "settings",
      "user_notes",
    ]);
    await db.destroy();
  });

  test("reopening a file keeps data and does not re-run migrations", async () => {
    const file = tempFile();
    const first = await openDb(file);
    await first
      .insertInto("layouts")
      .values({ id: "gaming", name: "Gaming", data: "{}", updated_at: 1 })
      .execute();
    await first.destroy();

    const second = await openDb(file);
    expect(await second.selectFrom("layouts").select("name").execute()).toEqual([
      { name: "Gaming" },
    ]);
    const migrations = await sql`select name from kysely_migration`.execute(second);
    expect(migrations.rows).toHaveLength(2);
    await second.destroy();
  });

  // Kysely runs each migration statement as its own commit. In the default rollback-journal mode
  // every commit creates, fsyncs and deletes a journal file, which a loaded Windows runner (and
  // its antivirus) turned into a 9.8 s open (#331). WAL appends to one file and, with
  // synchronous=NORMAL, only fsyncs at checkpoints.
  test("a file database uses WAL with synchronous=NORMAL", async () => {
    const db = await openDb(tempFile());
    const mode = await sql<{ journal_mode: string }>`pragma journal_mode`.execute(db);
    const sync = await sql<{ synchronous: number }>`pragma synchronous`.execute(db);
    expect(mode.rows[0]?.journal_mode).toBe("wal");
    expect(sync.rows[0]?.synchronous).toBe(1);
    await db.destroy();
  });
});

describe("settings", () => {
  test("stores JSON values by key", async () => {
    const db = await openDb();
    const s = settings(db);
    expect(await s.get("ui.language")).toBeUndefined();
    await s.set("ui.language", "es");
    await s.set("ui.language", "en");
    await s.set("chat.limits", { max: 500, emotes: true });
    expect(await s.get("ui.language")).toBe("en");
    expect(await s.get("chat.limits")).toEqual({ max: 500, emotes: true });
    await db.destroy();
  });

  test.each([
    ...SECRET_NAMES,
    "obs.password",
    "twitch.oauthToken",
    "euler.apiKey",
    "streamlabs.token",
    "tiktok.streamKey",
    "client_secret",
  ])("refuses to store the secret-looking key %s", async (key) => {
    const db = await openDb();
    await expect(settings(db).set(key, "hunter2")).rejects.toThrow(/secret/i);
    expect(await db.selectFrom("settings").selectAll().execute()).toEqual([]);
    await db.destroy();
  });
});

// CI runs vitest on Node; this runs the same code under Bun on each runner.
test("works under Bun", () => {
  const file = tempFile();
  const probe = join(import.meta.dirname, "..", "fixtures", "db-probe.ts");
  const out = execFileSync("bun", [probe, file], { encoding: "utf8", timeout: 30_000 });
  expect(JSON.parse(out.trim())).toEqual({ runtime: "bun", value: { ok: true } });
}, 60_000);
