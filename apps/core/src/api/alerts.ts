// SPDX-License-Identifier: AGPL-3.0-only
// REST for the alert queue (#59). The state itself goes out as `alerts` frames on /api/ws.
import { randomUUID } from "node:crypto";
import { Alert, AlertConfig, Platform, StreamEventType } from "@hypedesk/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { AlertQueue } from "../alerts/index.ts";

/** "Test alert" in Settings (#281): a fake event of a type, for one canvas or all. */
const TestAlert = z.object({
  type: StreamEventType,
  platform: Platform,
  amount: z.number().nonnegative().optional(),
  canvas: Alert.shape.canvas,
});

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
    .post("/test", async (c) => {
      const parsed = TestAlert.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success)
        return c.json({ error: "invalid_test", issues: parsed.error.issues }, 400);
      const { type, platform, amount, canvas } = parsed.data;
      queue.test(
        {
          id: `test-${randomUUID()}`,
          platform,
          sourceId: "test",
          type,
          user: {
            platform,
            id: "hypedesk",
            login: "hypedesk",
            displayName: "HypeDesk",
            badges: [],
            roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
          },
          ...(amount === undefined ? {} : { amount }),
          ...(type === "tiktokGift" ? { giftName: "Rose" } : {}),
          ...(type === "redemption" ? { reward: { id: "test", title: "Test" } } : {}),
          message: "Test alert",
          timestamp: Date.now(),
        },
        canvas,
      );
      return ok();
    })
    .post("/replay/:id", (c) =>
      queue.replay(c.req.param("id")) ? ok() : c.json({ error: "unknown_alert" }, 404),
    );
}
