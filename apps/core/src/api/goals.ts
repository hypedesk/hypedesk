// SPDX-License-Identifier: AGPL-3.0-only
// REST for goals (#310), mounted at /api/goals. The list also goes out as `goals` frames on /api/ws and
// to overlay widgets (`hypedesk:goals`).
import { Hono } from "hono";
import { z } from "zod";
import { GoalInput, GoalPatch, type Goals } from "../goals/index.ts";

const Adjust = z.object({ by: z.number() });

export function goalRoutes(goals: Goals) {
  const json = async <S extends z.ZodType>(req: Request, schema: S) =>
    schema.safeParse(await req.json().catch(() => undefined));
  const invalid = (issues: z.core.$ZodIssue[]) =>
    Response.json({ error: "invalid_body", issues }, { status: 400 });
  const found = (g: unknown) =>
    g ? Response.json(g) : Response.json({ error: "not_found" }, { status: 404 });
  return new Hono()
    .get("/", (c) => c.json(goals.list()))
    .post("/", async (c) => {
      const p = await json(c.req.raw, GoalInput);
      if (!p.success) return invalid(p.error.issues);
      return c.json(await goals.create(p.data), 201);
    })
    .patch("/:id", async (c) => {
      const p = await json(c.req.raw, GoalPatch);
      if (!p.success) return invalid(p.error.issues);
      return found(await goals.update(c.req.param("id"), p.data));
    })
    .delete("/:id", async (c) =>
      (await goals.remove(c.req.param("id")))
        ? new Response(null, { status: 204 })
        : c.json({ error: "not_found" }, 404),
    )
    .post("/:id/reset", async (c) => found(await goals.reset(c.req.param("id"))))
    .post("/:id/adjust", async (c) => {
      const p = await json(c.req.raw, Adjust);
      if (!p.success) return invalid(p.error.issues);
      return found(await goals.adjust(c.req.param("id"), p.data.by));
    });
}
