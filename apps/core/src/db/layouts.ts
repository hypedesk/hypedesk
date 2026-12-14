// SPDX-License-Identifier: AGPL-3.0-only
// Named layouts (#40). `data` holds a layout already validated against layout.schema.json.
import type { Layout } from "@hypedesk/widget-sdk/layout";
import { type Db, settings } from "./index.ts";
import { ACTIVE_LAYOUT_KEY as ACTIVE } from "./keys.ts";

export function layouts(db: Db) {
  return {
    list: () =>
      db
        .selectFrom("layouts")
        .select(["id", "name", "updated_at as updatedAt"])
        .orderBy("name")
        .orderBy("id")
        .execute(),
    async get(id: string): Promise<Layout | undefined> {
      const row = await db
        .selectFrom("layouts")
        .select("data")
        .where("id", "=", id)
        .executeTakeFirst();
      return row && JSON.parse(row.data);
    },
    async put(id: string, layout: Layout): Promise<void> {
      const row = { id, name: layout.name, data: JSON.stringify(layout), updated_at: Date.now() };
      await db
        .insertInto("layouts")
        .values(row)
        .onConflict((oc) =>
          oc
            .column("id")
            .doUpdateSet({ name: row.name, data: row.data, updated_at: row.updated_at }),
        )
        .execute();
    },
    /** False when there was no such layout. Deleting the active one clears the active id. */
    async delete(id: string): Promise<boolean> {
      const { numDeletedRows } = await db
        .deleteFrom("layouts")
        .where("id", "=", id)
        .executeTakeFirst();
      if (numDeletedRows === 0n) return false;
      if ((await this.active()) === id) await settings(db).set(ACTIVE, null);
      return true;
    },
    active: async () => ((await settings(db).get(ACTIVE)) as string | null | undefined) ?? null,
    setActive: (id: string) => settings(db).set(ACTIVE, id),
  };
}
