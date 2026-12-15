// SPDX-License-Identifier: AGPL-3.0-only
// REST for stream info (#311), mounted at /api/stream-info. The state also goes out as `streamInfo`
// frames on /api/ws. `POST /apply` sets the title and category on the platforms (#60).
import { MainPlatform, Platform, StreamInfoOverride } from "@hypedesk/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { Bus } from "../bus/index.ts";
import { MessageError } from "../messages.ts";
import { applyStreamInfo, type StreamInfoStore } from "../stream-info/index.ts";
import { errorBody, parseBody } from "./http.ts";

const Override = StreamInfoOverride.refine((o) => o.game || o.title, "game or title required");

// Twitch caps titles at 140 characters.
const Apply = z
  .object({
    platforms: z.array(Platform).min(1),
    title: z.string().trim().min(1).max(140).optional(),
    category: z.string().trim().min(1).max(200).optional(),
  })
  .refine((b) => b.title || b.category, "title or category required");

/** Minimum gap between two applies (BRIEF §10 rate limits); a double click must not hit the APIs twice. */
export const APPLY_INTERVAL_MS = 5000;

export function streamInfoRoutes(info: StreamInfoStore, bus: Pick<Bus, "actionSource">) {
  const ok = () => new Response(null, { status: 204 });
  // ponytail: one gap for every platform; per-platform limits if a platform needs a longer one.
  let lastApply = Number.NEGATIVE_INFINITY;
  return new Hono()
    .post("/apply", async (c) => {
      const p = await parseBody(c, Apply);
      if (p.error) return p.error;
      const wait = lastApply + APPLY_INTERVAL_MS - Date.now();
      if (wait > 0)
        return c.json(
          errorBody(
            new MessageError("streaminfo.rateLimited", { seconds: Math.ceil(wait / 1000) }),
          ),
          429,
        );
      lastApply = Date.now();
      return c.json({ results: await applyStreamInfo(info, bus, p.data) });
    })
    .get("/", (c) => c.json(info.state()))
    .put("/main", async (c) => {
      const p = await parseBody(c, z.object({ platform: MainPlatform }));
      if (p.error) return p.error;
      info.setMain(p.data.platform);
      return ok();
    })
    .put("/override", async (c) => {
      const p = await parseBody(c, Override);
      if (p.error) return p.error;
      info.setOverride(p.data);
      return ok();
    })
    .delete("/override", () => {
      info.setOverride(undefined);
      return ok();
    });
}
