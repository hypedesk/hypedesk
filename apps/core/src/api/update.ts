// SPDX-License-Identifier: AGPL-3.0-only
// REST for the in-app updater (#227), mounted at /api/update. Packaged Windows build only.
import { Hono } from "hono";
import type { createUpdater } from "../update/index.ts";
import { errorBody } from "./http.ts";

export function updateRoutes(updater: ReturnType<typeof createUpdater>) {
  return new Hono()
    .get("/", async (c) => {
      // ?wait=1 (#455): the dashboard starts with the core, before its first check has answered.
      if (c.req.query("wait")) await updater.waitFirst();
      return c.json(updater.report());
    })
    .post("/check", async (c) => {
      await updater.checkNow();
      return c.json(updater.report());
    })
    .post("/dismiss", (c) => {
      updater.dismiss();
      return c.body(null, 204);
    })
    .post("/install", (c) => {
      if (!updater.canInstall()) return c.json(errorBody("update.none"), 409);
      void updater.install();
      return c.body(null, 202);
    });
}
