// SPDX-License-Identifier: AGPL-3.0-only
// Local persistence (BRIEF §3). Secrets never go here: they live in the OS keychain (../secrets).
import { DatabaseSync } from "node:sqlite";
import { type Generated, Kysely, SqliteDialect } from "kysely";
import { Migrator } from "kysely/migration";
import { SECRET_NAMES } from "../secrets/index.ts";
import { migrations } from "./migrations.ts";

export interface Database {
  settings: { key: string; value: string; updated_at: number };
  layouts: { id: string; name: string; data: string; updated_at: number };
  installed_themes: { id: string; version: string; manifest: string; installed_at: number };
  user_notes: {
    id: Generated<number>;
    platform: string;
    user_id: string;
    body: string;
    created_at: number;
    updated_at: number;
  };
  sessions: {
    id: Generated<number>;
    started_at: number;
    ended_at: number | null;
    summary: Generated<string>;
  };
  /** Goals (#310); `data` holds a Goal validated against Goal.schema.json. */
  goals: { id: string; data: string; created_at: number };
}

export type Db = Kysely<Database>;

/** Opens (or creates) the database and runs pending migrations. Works on Bun and Node. */
export async function openDb(path = ":memory:"): Promise<Db> {
  const raw = new DatabaseSync(path);
  // Kysely commits each migration statement on its own. WAL with synchronous=NORMAL skips the
  // per-commit journal file and fsyncs, which made opening a file DB take seconds on Windows
  // (#331). A crash can lose the last commits, never corrupt the file. No-op for ":memory:".
  raw.exec("pragma journal_mode = wal; pragma synchronous = normal");
  // node:sqlite has no Kysely driver; SqliteDialect takes this better-sqlite3-shaped subset.
  const database = {
    close: () => raw.close(),
    prepare(query: string) {
      const stmt = raw.prepare(query);
      return {
        reader: stmt.columns().length > 0,
        all: (params: readonly unknown[]) => stmt.all(...(params as never[])),
        run: (params: readonly unknown[]) => stmt.run(...(params as never[])),
        iterate: (params: readonly unknown[]) => stmt.iterate(...(params as never[])),
      };
    },
  };
  const db = new Kysely<Database>({ dialect: new SqliteDialect({ database }) });
  const { error } = await new Migrator({
    db,
    provider: { getMigrations: async () => migrations },
  }).migrateToLatest();
  if (error) {
    await db.destroy();
    throw error;
  }
  return db;
}

const SECRET_KEY = /pass(word)?|secret|token|api.?key|stream.?key/i;

/** Key → JSON value store. Refuses anything that looks like a secret. */
export function settings(db: Db) {
  return {
    async get(key: string): Promise<unknown> {
      const row = await db
        .selectFrom("settings")
        .select("value")
        .where("key", "=", key)
        .executeTakeFirst();
      return row && JSON.parse(row.value);
    },
    async set(key: string, value: unknown): Promise<void> {
      if ((SECRET_NAMES as readonly string[]).includes(key) || SECRET_KEY.test(key))
        throw new TypeError(`"${key}" looks like a secret: store it in the keychain, not settings`);
      const row = { key, value: JSON.stringify(value), updated_at: Date.now() };
      await db
        .insertInto("settings")
        .values(row)
        .onConflict((oc) =>
          oc.column("key").doUpdateSet({ value: row.value, updated_at: row.updated_at }),
        )
        .execute();
    },
  };
}
