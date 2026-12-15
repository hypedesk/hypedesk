// SPDX-License-Identifier: AGPL-3.0-only
// REST for the OBS widget (#62), mounted at /api/obs: state (polled), scene switch, clip markers and
// manual reconnect. The OBS password never appears here.
import { Hono } from "hono";
import { z } from "zod";
import { MessageError } from "../messages.ts";
import type { ObsControl } from "../obs/index.ts";
import { errorBody, parseBody } from "./http.ts";

export function obsRoutes(obs: ObsControl) {
  const app = new Hono();
  app.get("/", async (c) => c.json(await obs.state()));
  app.post("/scene", async (c) => {
    const p = await parseBody(c, z.object({ scene: z.string().min(1).max(500) }));
    if (p.error) return p.error;
    try {
      await obs.setScene(p.data.scene);
    } catch (e) {
      const offline = e instanceof MessageError && e.msg.code === "source.notConnected";
      return c.json(errorBody(e), offline ? 409 : 502);
    }
    return c.body(null, 204);
  });
  app.post("/markers", async (c) => {
    const p = await parseBody(c, z.object({ note: z.string().trim().max(200).optional() }));
    if (p.error) return p.error;
    return c.json(await obs.addMarker(p.data.note || undefined), 201);
  });
  app.post("/reconnect", async (c) => {
    await obs.reconnect();
    return c.body(null, 204);
  });
  return app;
}
