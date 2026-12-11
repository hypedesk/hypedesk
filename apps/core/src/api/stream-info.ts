// SPDX-License-Identifier: AGPL-3.0-only
// REST for stream info (#311), mounted at /api/stream-info. The state also goes out as `streamInfo`
// frames on /api/ws.
import { MainPlatform, StreamInfoOverride } from "@hypedesk/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { StreamInfoStore } from "../stream-info/index.ts";

const Override = StreamInfoOverride.refine((o) => o.game || o.title, "game or title required");

export function streamInfoRoutes(info: StreamInfoStore) {
  const ok = () => new Response(null, { status: 204 });
  const json = async <S extends z.ZodType>(req: Request, schema: S) =>
    schema.safeParse(await req.json().catch(() => undefined));
  return new Hono()
    .get("/", (c) => c.json(info.state()))
    .put("/main", async (c) => {
      const p = await json(c.req.raw, z.object({ platform: MainPlatform }));
      if (!p.success) return c.json({ error: "invalid_body", issues: p.error.issues }, 400);
      info.setMain(p.data.platform);
      return ok();
    })
    .put("/override", async (c) => {
      const p = await json(c.req.raw, Override);
      if (!p.success) return c.json({ error: "invalid_body", issues: p.error.issues }, 400);
      info.setOverride(p.data);
      return ok();
    })
    .delete("/override", () => {
      info.setOverride(undefined);
      return ok();
    });
}
