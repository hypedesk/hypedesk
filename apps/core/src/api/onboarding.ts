// SPDX-License-Identifier: AGPL-3.0-only
// First-launch flag for the onboarding wizard (#49, BRIEF §5): stored in SQLite settings, so every
// dashboard (desktop, dock, phone) sees the same answer.
import { Hono } from "hono";
import { z } from "zod";
import { type Db, settings } from "../db/index.ts";
import { parseBody } from "./http.ts";

const KEY = "onboarding.done";
const Body = z.object({ done: z.boolean() });

export function onboardingRoutes(db: Db) {
  const store = settings(db);
  return new Hono()
    .get("/", async (c) => c.json({ done: (await store.get(KEY)) === true }))
    .put("/", async (c) => {
      const parsed = await parseBody(c, Body, "invalid_request");
      if (parsed.error) return parsed.error;
      await store.set(KEY, parsed.data.done);
      return c.body(null, 204);
    });
}
