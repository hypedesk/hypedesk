// SPDX-License-Identifier: AGPL-3.0-only
// Stored goals (#310). `data` holds a Goal; callers validate it when they read it back.
import type { Goal } from "@hypedesk/shared";
import { sql } from "kysely";
import type { Db } from "./index.ts";

export function goals(db: Db) {
  return {
    /** Parsed `data` of every goal, in creation order. */
    list: async (): Promise<unknown[]> =>
      (
        await db
          .selectFrom("goals")
          .select("data")
          .orderBy("created_at")
          .orderBy(sql`rowid`)
          .execute()
      ).map((row) => JSON.parse(row.data)),
    /** Inserts or replaces; a replaced goal keeps its creation time. */
    put: (g: Goal) =>
      db
        .insertInto("goals")
        .values({ id: g.id, data: JSON.stringify(g), created_at: Date.now() })
        .onConflict((oc) => oc.column("id").doUpdateSet({ data: JSON.stringify(g) }))
        .execute(),
    delete: (id: string) => db.deleteFrom("goals").where("id", "=", id).execute(),
  };
}
