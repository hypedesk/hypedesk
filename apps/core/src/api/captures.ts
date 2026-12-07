// SPDX-License-Identifier: AGPL-3.0-only
// Off-switch of the raw capture (#206): on unless set to false.
import { Hono } from "hono";
import { z } from "zod";
import { type Db, settings } from "../db/index.ts";
import { CAPTURE_KEY } from "../sources/capture.ts";

const Body = z.object({ enabled: z.boolean() });

export function captureRoutes(db: Db) {
  const store = settings(db);
  return new Hono()
    .get("/", async (c) => c.json({ enabled: (await store.get(CAPTURE_KEY)) !== false }))
    .put("/", async (c) => {
      const parsed = Body.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
      await store.set(CAPTURE_KEY, parsed.data.enabled);
      return c.body(null, 204);
    });
}
