// SPDX-License-Identifier: AGPL-3.0-only
// Versioned migrations: append a new key, never edit a shipped one. Kysely runs them in name order.
import { type Kysely, sql } from "kysely";
import type { Migration } from "kysely/migration";

export const migrations: Record<string, Migration> = {
  "0001_initial": {
    async up(db: Kysely<unknown>) {
      // Timestamps are Unix milliseconds; JSON columns hold schema-validated documents.
      await db.schema
        .createTable("settings")
        .addColumn("key", "text", (c) => c.primaryKey())
        .addColumn("value", "text", (c) => c.notNull())
        .addColumn("updated_at", "integer", (c) => c.notNull())
        .execute();
      await db.schema
        .createTable("layouts")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("data", "text", (c) => c.notNull())
        .addColumn("updated_at", "integer", (c) => c.notNull())
        .execute();
      await db.schema
        .createTable("installed_themes")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("version", "text", (c) => c.notNull())
        .addColumn("manifest", "text", (c) => c.notNull())
        .addColumn("installed_at", "integer", (c) => c.notNull())
        .execute();
      // Notes a streamer or mod keeps about a chat user.
      await db.schema
        .createTable("user_notes")
        .addColumn("id", "integer", (c) => c.primaryKey().autoIncrement())
        .addColumn("platform", "text", (c) => c.notNull())
        .addColumn("user_id", "text", (c) => c.notNull())
        .addColumn("body", "text", (c) => c.notNull())
        .addColumn("created_at", "integer", (c) => c.notNull())
        .addColumn("updated_at", "integer", (c) => c.notNull())
        .execute();
      await db.schema
        .createIndex("user_notes_user")
        .on("user_notes")
        .columns(["platform", "user_id"])
        .execute();
      // Stream session history; `summary` is a JSON document (platforms, counts, peaks).
      await db.schema
        .createTable("sessions")
        .addColumn("id", "integer", (c) => c.primaryKey().autoIncrement())
        .addColumn("started_at", "integer", (c) => c.notNull())
        .addColumn("ended_at", "integer")
        .addColumn("summary", "text", (c) => c.notNull().defaultTo(sql`'{}'`))
        .execute();
    },
  },
  "0002_goals": {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("goals")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("data", "text", (c) => c.notNull())
        .addColumn("created_at", "integer", (c) => c.notNull())
        .execute();
    },
  },
};
