// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Kysely, SqliteDialect, sql } from "kysely";
import { type Migration, Migrator } from "kysely/migration";
import { afterEach, describe, expect, test } from "vitest";
import { type Database, openDb, settings } from "../../src/db/index.ts";
import { migrations } from "../../src/db/migrations.ts";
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
  // A database left by an older release: only the first migration ran, and the user has data in it.
  test("an older database opens with its layouts, settings and notes kept", async () => {
    const file = tempFile();
    const raw = new DatabaseSync(file);
    const old = new Kysely<Database>({
      dialect: new SqliteDialect({
        database: {
          close: () => raw.close(),
          prepare(query: string) {
            const stmt = raw.prepare(query);
            return {
              reader: stmt.columns().length > 0,
              all: (p: readonly unknown[]) => stmt.all(...(p as never[])),
              run: (p: readonly unknown[]) => stmt.run(...(p as never[])),
              iterate: (p: readonly unknown[]) => stmt.iterate(...(p as never[])),
            };
          },
        },
      }),
    });
    const first = { "0001_initial": migrations["0001_initial"] as Migration };
    await new Migrator({
      db: old,
      provider: { getMigrations: async () => first },
    }).migrateToLatest();
    await old
      .insertInto("layouts")
      .values({ id: "gaming", name: "Gaming", data: "{}", updated_at: 1 })
      .execute();
    await old
      .insertInto("settings")
      .values({ key: "ui.language", value: '"es"', updated_at: 1 })
      .execute();
    await old
      .insertInto("user_notes")
      .values({ platform: "twitch", user_id: "u1", body: "regular", created_at: 1, updated_at: 1 })
      .execute();
    await old.destroy();

    const db = await openDb(file);
    expect(await db.selectFrom("layouts").select("name").execute()).toEqual([{ name: "Gaming" }]);
    expect(await settings(db).get("ui.language")).toBe("es");
    expect(await db.selectFrom("user_notes").select("body").execute()).toEqual([
      { body: "regular" },
    ]);
    expect(await db.selectFrom("goals").selectAll().execute()).toEqual([]);
    await db.destroy();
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
