// SPDX-License-Identifier: AGPL-3.0-only
// REST for the alert queue (#59). The state itself goes out as `alerts` frames on /api/ws.
import { AlertConfig } from "@hypedesk/shared";
import { Hono } from "hono";
import type { AlertQueue } from "../alerts/index.ts";

/** `save` persists a new config; without it the config lasts until the core stops. */
export function alertRoutes(
  queue: AlertQueue,
  save: (c: AlertConfig) => Promise<void> = async () => {},
) {
  const ok = () => new Response(null, { status: 204 });
  const act = (run: () => void) => () => {
    run();
    return ok();
  };
  return new Hono()
    .get("/", (c) => c.json(queue.state()))
    .get("/config", (c) => c.json(queue.config()))
    .put("/config", async (c) => {
      const parsed = AlertConfig.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success)
        return c.json({ error: "invalid_config", issues: parsed.error.issues }, 400);
      await save(parsed.data);
      queue.setConfig(parsed.data);
      return ok();
    })
    .post("/pause", act(queue.pause))
    .post("/resume", act(queue.resume))
    .post("/skip", act(queue.skip))
    .post("/clear", act(queue.clear))
    .post("/replay/:id", (c) =>
      queue.replay(c.req.param("id")) ? ok() : c.json({ error: "unknown_alert" }, 404),
    );
}
