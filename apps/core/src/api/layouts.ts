// SPDX-License-Identifier: AGPL-3.0-only
// REST for named layouts (#40). Every stored layout passes layout.schema.json first.
import { validateLayout } from "@hypedesk/widget-sdk/layout";
import { Hono } from "hono";
import type { Db } from "../db/index.ts";
import { layouts } from "../db/layouts.ts";
import { errorBody } from "./http.ts";

const ID = /^[\w-]{1,64}$/;

/** `onChange` runs after every write, so a per-widget OBS source follows its settings (#262). */
export function layoutRoutes(db: Db, onChange: (id: string) => void = () => {}) {
  const repo = layouts(db);
  return new Hono()
    .get("/", async (c) => c.json({ active: await repo.active(), layouts: await repo.list() }))
    .get("/:id", async (c) => {
      const layout = await repo.get(c.req.param("id"));
      return layout ? c.json(layout) : c.json(errorBody("unknown_layout"), 404);
    })
    .put("/:id", async (c) => {
      const id = c.req.param("id");
      if (!ID.test(id)) return c.json(errorBody("invalid_id"), 400);
      const result = validateLayout(await c.req.json().catch(() => undefined));
      if (!result.ok) return c.json(errorBody("invalid_layout", { errors: result.errors }), 400);
      await repo.put(id, result.layout);
      onChange(id);
      return c.body(null, 204);
    })
    .delete("/:id", async (c) => {
      const id = c.req.param("id");
      if (!(await repo.delete(id))) return c.json(errorBody("unknown_layout"), 404);
      onChange(id);
      return c.body(null, 204);
    })
    .post("/:id/activate", async (c) => {
      const id = c.req.param("id");
      if (!(await repo.get(id))) return c.json(errorBody("unknown_layout"), 404);
      await repo.setActive(id);
      onChange(id);
      return c.body(null, 204);
    });
}
