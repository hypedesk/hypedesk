// SPDX-License-Identifier: AGPL-3.0-only
// Installed themes and the active one (#41). Themes are data: validated, stored, never executed.
import { createHash } from "node:crypto";
import {
  highContrast,
  neutral,
  neutralLight,
  type Theme,
  validateTheme,
} from "@hypedesk/theme-kit";
import { Hono } from "hono";
import { z } from "zod";
import { type Db, settings } from "../db/index.ts";

export const MAX_THEME_BYTES = 256 * 1024;
const ACTIVE_KEY = "theme.active";
const BUILTIN: Record<string, Theme> = {
  "builtin:neutral": neutral,
  "builtin:neutral-light": neutralLight,
  "builtin:high-contrast": highContrast,
};
const DEFAULT_ID = "builtin:neutral";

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

const installed = async (db: Db) =>
  (await db.selectFrom("installed_themes").selectAll().orderBy("installed_at").execute()).map(
    (row) => ({ id: row.id, official: false, theme: JSON.parse(row.manifest) as Theme }),
  );

/** Every theme, official first, and the active one's id (a missing one falls back to Neutral). */
async function listThemes(db: Db) {
  const themes = [
    ...Object.entries(BUILTIN).map(([id, theme]) => ({ id, official: true, theme })),
    ...(await installed(db)),
  ];
  const stored = await settings(db).get(ACTIVE_KEY);
  const active = themes.some((t) => t.id === stored) ? (stored as string) : DEFAULT_ID;
  return { active, themes };
}

/** The active theme, for pages the core renders itself (the OBS overlays, #262). */
export const activeTheme = async (db: Db): Promise<Theme> => {
  const { active, themes } = await listThemes(db);
  return themes.find((t) => t.id === active)?.theme ?? neutral;
};

export function themeRoutes(
  db: Db,
  { fetch: http = fetch, timeoutMs = 10_000, onChange = () => {} }: ThemeRoutesOptions = {},
) {
  const store = settings(db);

  const exists = async (id: string) =>
    id in BUILTIN ||
    !!(await db
      .selectFrom("installed_themes")
      .select("id")
      .where("id", "=", id)
      .executeTakeFirst());

  const fetchTheme = async (url: string): Promise<{ text: string } | FetchError> => {
    let res: Response;
    try {
      // No redirects: a redirect could downgrade to http. ponytail: allow https→https if needed.
      res = await http(url, { redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      const name = (error as Error)?.name;
      return {
        error: name === "TimeoutError" || name === "AbortError" ? "timeout" : "unreachable",
      };
    }
    if (!res.ok) return { error: "http_status", status: res.status };
    const text = await readLimited(res, MAX_THEME_BYTES);
    return text === null ? { error: "too_large" } : { text };
  };

  return new Hono()
    .get("/", async (c) => c.json(await listThemes(db)))
    .post("/", async (c) => {
      const result = validateTheme(await c.req.json().catch(() => undefined));
      if (!result.ok) return c.json({ error: "invalid_theme", errors: result.errors }, 400);
      const manifest = JSON.stringify(result.theme);
      if (Buffer.byteLength(manifest) > MAX_THEME_BYTES) return c.json({ error: "too_large" }, 413);
      const row = {
        id: slug(result.theme.name),
        version: createHash("sha256").update(manifest).digest("hex").slice(0, 12),
        manifest,
        installed_at: Date.now(),
      };
      await db
        .insertInto("installed_themes")
        .values(row)
        .onConflict((oc) =>
          oc.column("id").doUpdateSet({ version: row.version, manifest: row.manifest }),
        )
        .execute();
      // Installing a theme that is not the active one changes nothing on stream.
      if ((await listThemes(db)).active === row.id) onChange();
      return c.json({ id: row.id, version: row.version }, 201);
    })
    .put("/active", async (c) => {
      const parsed = z
        .object({ id: z.string().min(1).max(100) })
        .safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
      if (!(await exists(parsed.data.id))) return c.json({ error: "unknown_theme" }, 404);
      await store.set(ACTIVE_KEY, parsed.data.id);
      onChange();
      return c.body(null, 204);
    })
    .post("/fetch", async (c) => {
      const parsed = z
        .object({ url: z.url().max(2048) })
        .safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
      if (new URL(parsed.data.url).protocol !== "https:")
        return c.json({ error: "https_only" }, 400);
      const result = await fetchTheme(parsed.data.url);
      return "text" in result ? c.json(result) : c.json(result, 502);
    });
}
