// SPDX-License-Identifier: AGPL-3.0-only
// REST for themes (#41), mounted at /api/themes: install, pick the active one, fetch one by URL.
import { createHash } from "node:crypto";
import { validateTheme } from "@hypedesk/theme-kit";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../db/index.ts";
import { themes as storedThemes } from "../db/themes.ts";
import { BUILTIN, listThemes } from "../themes/index.ts";
import { errorBody, parseBody } from "./http.ts";

export const MAX_THEME_BYTES = 256 * 1024;

const slug = (name: string) =>
  name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "theme";

export interface ThemeRoutesOptions {
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
  /** Called after the active theme changes (or is reinstalled), so OBS sources can follow (#262). */
  onChange?: () => void;
}

type FetchError = { error: string; status?: number };

/** Reads a body up to `max` bytes; `null` when it is larger. */
async function readLimited(res: Response, max: number): Promise<string | null> {
  if (Number(res.headers.get("content-length") ?? 0) > max) return null;
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function themeRoutes(
  db: Db,
  { fetch: http = fetch, timeoutMs = 10_000, onChange = () => {} }: ThemeRoutesOptions = {},
) {
  const store = storedThemes(db);

  const exists = async (id: string) => id in BUILTIN || (await store.has(id));

  const fetchTheme = async (url: string): Promise<{ text: string } | FetchError> => {
    try {
      // No redirects: a redirect could downgrade to http. ponytail: allow https→https if needed.
      const res = await http(url, { redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) return errorBody("http_status", { status: res.status });
      // Inside the try: a body that stalls hits the same timeout, not a plain 500 (#518).
      const text = await readLimited(res, MAX_THEME_BYTES);
      return text === null ? errorBody("too_large") : { text };
    } catch (error) {
      const name = (error as Error)?.name;
      return {
        error: name === "TimeoutError" || name === "AbortError" ? "timeout" : "unreachable",
      };
    }
  };

  return new Hono()
    .get("/", async (c) => c.json(await listThemes(db)))
    .post("/", async (c) => {
      const result = validateTheme(await c.req.json().catch(() => undefined));
      if (!result.ok) return c.json(errorBody("invalid_theme", { errors: result.errors }), 400);
      const manifest = JSON.stringify(result.theme);
      if (Buffer.byteLength(manifest) > MAX_THEME_BYTES) return c.json(errorBody("too_large"), 413);
      const row = {
        id: slug(result.theme.name),
        version: createHash("sha256").update(manifest).digest("hex").slice(0, 12),
        manifest,
      };
      await store.put(row);
      // Installing a theme that is not the active one changes nothing on stream.
      if ((await listThemes(db)).active === row.id) onChange();
      return c.json({ id: row.id, version: row.version }, 201);
    })
    .put("/active", async (c) => {
      const parsed = await parseBody(
        c,
        z.object({ id: z.string().min(1).max(100) }),
        "invalid_request",
      );
      if (parsed.error) return parsed.error;
      if (!(await exists(parsed.data.id))) return c.json(errorBody("unknown_theme"), 404);
      await store.setActive(parsed.data.id);
      onChange();
      return c.body(null, 204);
    })
    .post("/fetch", async (c) => {
      const parsed = await parseBody(c, z.object({ url: z.url().max(2048) }), "invalid_request");
      if (parsed.error) return parsed.error;
      if (new URL(parsed.data.url).protocol !== "https:")
        return c.json(errorBody("https_only"), 400);
      const result = await fetchTheme(parsed.data.url);
      return "text" in result ? c.json(result) : c.json(result, 502);
    });
}
