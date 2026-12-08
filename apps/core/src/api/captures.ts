// SPDX-License-Identifier: AGPL-3.0-only
// Off-switch of the raw capture (#206): on unless set to false. Session recording (#264): off unless true.
import { Hono } from "hono";
import { z } from "zod";
import { type Db, settings } from "../db/index.ts";
import { CAPTURE_KEY, RECORD_KEY } from "../sources/capture.ts";

const Body = z
  .object({ enabled: z.boolean().optional(), recording: z.boolean().optional() })
  .refine((b) => b.enabled !== undefined || b.recording !== undefined);

export interface CaptureRouteOptions {
  /** The captures folder, shown so the user can find the recordings. */
  dir?: string;
  /** Applies a stored recording switch: the in-memory flag, and YouTube's subscription. */
  onRecording?: (on: boolean) => Promise<void>;
}

export function captureRoutes(db: Db, { dir, onRecording }: CaptureRouteOptions = {}) {
  const store = settings(db);
  return new Hono()
    .get("/", async (c) =>
      c.json({
        enabled: (await store.get(CAPTURE_KEY)) !== false,
        recording: (await store.get(RECORD_KEY)) === true,
        ...(dir && { dir }),
      }),
    )
    .put("/", async (c) => {
      const parsed = Body.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
      const { enabled, recording: on } = parsed.data;
      if (enabled !== undefined) await store.set(CAPTURE_KEY, enabled);
      // Applied after every write, not only on a change: two quick toggles can't leave them apart.
      if (on !== undefined) {
        await store.set(RECORD_KEY, on);
        await onRecording?.(on);
      }
      return c.body(null, 204);
    });
}
