// SPDX-License-Identifier: AGPL-3.0-only
// Serves the dashboard build (#166) on the core's origin, so one command runs everything and the
// Host/Origin checks of #22 apply without the Vite proxy.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";

/** `apps/dashboard/dist`, resolved from this file so it works from any cwd and on Windows. */
export const DASHBOARD_DIR = fileURLToPath(new URL("../../../dashboard/dist", import.meta.url)); // boundary-ok: the core serves the dashboard build from the installed app layout

// The Vite build has no inline scripts. Styles stay inline-capable: the theme engine writes a
// <style> element at runtime and React sets style attributes.
const csp = (host: string, frameSrc?: string) =>
  [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:", // Vite inlines small font files
    `connect-src 'self' ws://${host}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
    // The overlay editor previews an instance's page from the widget origin (#409).
    ...(frameSrc ? [`frame-src ${frameSrc}`] : []),
  ].join("; ");

/**
 * Undefined when the dashboard is not built (`bun run start` builds it). `frameSrc`: the widget
 * origin, when widgets are served.
 */
export function dashboardRoutes(root: string, frameSrc?: string) {
  if (!existsSync(join(root, "index.html"))) return undefined;
  const index = serveStatic({ root, path: "index.html" });
  return new Hono()
    .use("*", async (c, next) => {
      await next();
      c.header("Content-Security-Policy", csp(new URL(c.req.url).host, frameSrc));
      // Revalidate so a rebuild never leaves a stale index.html pointing at deleted assets.
      c.header("Cache-Control", "no-cache");
    })
    .use("*", serveStatic({ root }))
    .get("*", (c, next) =>
      // SPA fallback for client routes only: never for the API, overlays or missing files.
      /^\/(api|overlay)(\/|$)|\.[^/]+$/.test(c.req.path) ? next() : index(c, next),
    );
}
