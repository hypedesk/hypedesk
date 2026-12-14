// SPDX-License-Identifier: AGPL-3.0-only
// REST for the TikTok Go Live flow (#76), mounted at /api/golive. The stream key is returned only by
// GET /copy, and only for the clipboard target (BRIEF §4: the explicit copy panel). Never the token.
import { Hono } from "hono";
import { z } from "zod";
import type { GoLiveFlow } from "../golive/flow/index.ts";
import type { ObsSettings } from "../golive/targets/index.ts";
import { errorBody } from "../messages.ts";

const Category = z.object({ id: z.string().max(100), name: z.string().min(1).max(200) });
const Preset = z.object({ title: z.string().min(1).max(200), category: Category });
const Start = Preset.extend({
  save: z.boolean().optional(),
  target: z.enum(["aitum-vertical", "obs-main", "clipboard"]).optional(),
});
const ObsUrl = z.url({ protocol: /^wss?$/ }).max(500);

export interface GoLiveRouteOptions {
  /** Reads the provider token from a local Streamlabs Desktop install into the keychain (#73). */
  loadTokenFromPc?: () => Promise<void>;
  /** obs-websocket URL and connection test for Connections → OBS (#180). The password is never here. */
  obs?: ObsSettings;
}

export function goLiveRoutes(flow: GoLiveFlow, { loadTokenFromPc, obs }: GoLiveRouteOptions = {}) {
  const app = new Hono();
  const json = async <S extends z.ZodType>(req: Request, schema: S) =>
    schema.safeParse(await req.json().catch(() => undefined));
  const attempt = async (run: () => Promise<unknown>) => {
    try {
      await run();
      return new Response(null, { status: 204 });
    } catch (e) {
      // Flow errors are already redacted.
      return Response.json(errorBody(e), { status: 409 });
    }
  };

  app.get("/status", async (c) => c.json(await flow.status()));
  app.post("/enable", () => attempt(() => flow.setEnabled(true)));
  app.post("/disable", () => attempt(() => flow.setEnabled(false)));
  app.get("/categories", async (c) => {
    try {
      return c.json(await flow.categories(c.req.query("q") ?? ""));
    } catch (e) {
      return c.json(errorBody(e), 502);
    }
  });
  app.get("/preset", async (c) => c.json(await flow.preset()));
  app.put("/preset", async (c) => {
    const p = await json(c.req.raw, Preset);
    if (!p.success) return c.json({ error: "invalid_body" }, 400);
    return attempt(() => flow.savePreset(p.data));
  });
  app.post("/start", async (c) => {
    const p = await json(c.req.raw, Start);
    if (!p.success) return c.json({ error: "invalid_body" }, 400);
    return attempt(() => flow.start(p.data));
  });
  app.post("/end", () => attempt(() => flow.end()));
  app.post("/token/load-from-pc", async (c) =>
    loadTokenFromPc ? attempt(loadTokenFromPc) : c.json({ error: "unsupported" }, 501),
  );
  app.get("/copy", (c) => {
    const copy = flow.copy();
    c.header("cache-control", "no-store");
    return copy ? c.json(copy) : c.json({ error: "no_copy_panel" }, 404);
  });
  if (obs) {
    app.get("/obs", async (c) => c.json({ url: await obs.url() }));
    app.put("/obs", async (c) => {
      const p = await json(c.req.raw, z.object({ url: ObsUrl.nullable() }));
      if (!p.success) return c.json({ error: "invalid_body" }, 400);
      await obs.setUrl(p.data.url);
      return c.body(null, 204);
    });
    app.post("/obs/test", async (c) => {
      const p = await json(c.req.raw, z.object({ url: ObsUrl.optional() }));
      if (!p.success) return c.json({ error: "invalid_body" }, 400);
      return c.json({ result: await obs.test(p.data.url) });
    });
    // The overlay editor's preview background (#415). 502: OBS is off or refused, with the reason.
    app.get("/obs/scenes", async (c) => {
      try {
        return c.json({ scenes: await obs.scenes() });
      } catch (e) {
        return c.json(errorBody(e), 502);
      }
    });
    app.get("/obs/screenshot", async (c) => {
      const scene = z.string().min(1).max(500).safeParse(c.req.query("scene"));
      if (!scene.success) return c.json({ error: "invalid_body" }, 400);
      c.header("cache-control", "no-store");
      try {
        return c.json({ image: await obs.screenshot(scene.data) });
      } catch (e) {
        return c.json(errorBody(e), 502);
      }
    });
  }
  return app;
}
