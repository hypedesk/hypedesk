// SPDX-License-Identifier: AGPL-3.0-only
// Installed themes and the active theme id (#41). `manifest` holds a theme already validated.
import type { Theme } from "@hypedesk/theme-kit";
import { type Db, settings } from "./index.ts";
import { ACTIVE_THEME_KEY } from "./keys.ts";

export function themes(db: Db) {
  return {
    /** In install order. */
    list: async () =>
      (await db.selectFrom("installed_themes").selectAll().orderBy("installed_at").execute()).map(
        (row) => ({ id: row.id, theme: JSON.parse(row.manifest) as Theme }),
      ),
    has: async (id: string) =>
      !!(await db
        .selectFrom("installed_themes")
        .select("id")
        .where("id", "=", id)
        .executeTakeFirst()),
    /** Inserts or replaces; a reinstalled theme keeps its install time. */
    put: (row: { id: string; version: string; manifest: string }) =>
      db
        .insertInto("installed_themes")
        .values({ ...row, installed_at: Date.now() })
        .onConflict((oc) =>
          oc.column("id").doUpdateSet({ version: row.version, manifest: row.manifest }),
        )
        .execute(),
    active: () => settings(db).get(ACTIVE_THEME_KEY),
    setActive: (id: string) => settings(db).set(ACTIVE_THEME_KEY, id),
  };
}
