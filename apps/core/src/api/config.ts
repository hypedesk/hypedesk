// SPDX-License-Identifier: AGPL-3.0-only
// REST for configuration (BRIEF §3, #22), mounted at /api: read and action source per platform,
// sources started with the core (#161), and write-only secrets.
import { Platform } from "@hypedesk/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { Bus } from "../bus/index.ts";
import { SECRET_NAMES, type SecretStore } from "../secrets/index.ts";
import type { SourceStartup } from "../sources/startup.ts";
import { errorBody, parseBody } from "./http.ts";

const SourceSelection = z.object({
  read: z.string().min(1).nullable().optional(),
  action: z.string().min(1).nullable().optional(),
});
// The Go Live backup is the core's own (#533): no client sets or deletes it.
const SecretName = z.enum(SECRET_NAMES).exclude(["golive.backup"]);
const SecretValue = z.object({ value: z.string().min(1) });
const StartupSelection = z.object({ enabled: z.array(z.string().min(1)).max(50) });

export interface ConfigRouteDeps {
  bus: Bus;
  secrets: SecretStore;
  startup?: Pick<SourceStartup, "available" | "enabled" | "setEnabled" | "secretChanged">;
}

export function configRoutes({ bus, secrets, startup }: ConfigRouteDeps) {
  const app = new Hono();
  const selection: Partial<Record<Platform, { read?: string; action?: string }>> = {};

  app.get("/config", async (c) => {
    const status: Record<string, "set" | "not set"> = {};
    for (const name of SecretName.options) status[name] = await secrets.status(name);
    return c.json({
      sources: selection,
      secrets: { persistent: secrets.persistent, status },
      ...(startup ? { startup: { available: startup.available, enabled: startup.enabled() } } : {}),
    });
  });

  app.put("/config/startup", async (c) => {
    if (!startup) return c.json(errorBody("invalid_request"), 400);
    const parsed = await parseBody(c, StartupSelection, "invalid_request");
    if (parsed.error) return parsed.error;
    if (parsed.data.enabled.some((id) => !startup.available.includes(id)))
      return c.json(errorBody("unknown_source"), 400);
    await startup.setEnabled(parsed.data.enabled);
    return c.body(null, 204);
  });

  app.put("/config/sources/:platform", async (c) => {
    const platform = Platform.safeParse(c.req.param("platform"));
    if (!platform.success) return c.json(errorBody("invalid_request"), 400);
    const parsed = await parseBody(c, SourceSelection, "invalid_request");
    if (parsed.error) return parsed.error;
    const p = platform.data;
    const current = { ...selection[p] };
    for (const key of ["read", "action"] as const) {
      const value = parsed.data[key];
      if (value === undefined) continue;
      (key === "read" ? bus.setReadSource : bus.setActionSource)(p, value ?? undefined);
      if (value === null) delete current[key];
      else current[key] = value;
    }
    if (Object.keys(current).length) selection[p] = current;
    else delete selection[p];
    return c.body(null, 204);
  });

  // Write-only: no route ever returns a secret value.
  app.put("/secrets/:name", async (c) => {
    const name = SecretName.safeParse(c.req.param("name"));
    if (!name.success) return c.json(errorBody("invalid_request"), 400);
    const parsed = await parseBody(c, SecretValue, "invalid_request");
    if (parsed.error) return parsed.error;
    await secrets.set(name.data, parsed.data.value);
    await startup?.secretChanged(name.data);
    return c.body(null, 204);
  });

  app.delete("/secrets/:name", async (c) => {
    const name = SecretName.safeParse(c.req.param("name"));
    if (!name.success) return c.json(errorBody("invalid_request"), 400);
    await secrets.delete(name.data);
    await startup?.secretChanged(name.data);
    return c.body(null, 204);
  });

  return app;
}
