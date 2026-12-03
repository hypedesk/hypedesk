// SPDX-License-Identifier: AGPL-3.0-only
// REST for named layouts (#40). Every stored layout passes layout.schema.json first.
import { validateLayout } from "@hypedesk/widget-sdk/layout";
import { Hono } from "hono";
import type { Db } from "../db/index.ts";
import { layouts } from "../db/layouts.ts";

const ID = /^[\w-]{1,64}$/;

export function layoutRoutes(db: Db) {
  const repo = layouts(db);
  return new Hono()
    .get("/", async (c) => c.json({ active: await repo.active(), layouts: await repo.list() }))
    .get("/:id", async (c) => {
      const layout = await repo.get(c.req.param("id"));
      return layout ? c.json(layout) : c.json({ error: "unknown_layout" }, 404);
    })
    .put("/:id", async (c) => {
      const id = c.req.param("id");
      if (!ID.test(id)) return c.json({ error: "invalid_id" }, 400);
      const result = validateLayout(await c.req.json().catch(() => undefined));
      if (!result.ok) return c.json({ error: "invalid_layout", errors: result.errors }, 400);
      await repo.put(id, result.layout);
      return c.body(null, 204);
    })
    .delete("/:id", async (c) =>
      (await repo.delete(c.req.param("id")))
        ? c.body(null, 204)
        : c.json({ error: "unknown_layout" }, 404),
    )
    .post("/:id/activate", async (c) => {
      const id = c.req.param("id");
      if (!(await repo.get(id))) return c.json({ error: "unknown_layout" }, 404);
      await repo.setActive(id);
      return c.body(null, 204);
    });
}
