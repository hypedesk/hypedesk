// SPDX-License-Identifier: AGPL-3.0-only
// Asset packs (#281, BRIEF §6): media packs the user owns, in `<dataDir>/assets/<pack>/`. The core
// serves their files read-only at `/assets/<pack>/...` and keeps the active pack for the alert
// overlay. Packs are never committed; `packs/example` is the repo's original MIT example.
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";
import { AssetPack, PACK_FILE_TYPES } from "@hypedesk/shared";
import { Hono } from "hono";
import { z } from "zod";

/** A pack folder name: one plain path segment. */
const PackId = z
  .string()
  .regex(/^[\w .-]{1,100}$/)
  .refine((id) => id !== "." && id !== "..");

export interface PackEntry {
  id: string;
  pack?: AssetPack;
  /** Why the manifest did not load. */
  error?: string;
}

export interface Packs {
  dir: string;
  list(): Promise<PackEntry[]>;
  /** The active pack, as loaded on start, on a change and on every list (Settings open). */
  active(): { id: string; pack: AssetPack } | undefined;
  /** Loads a pack and makes it active (null: none); false when it is missing or invalid. */
  setActive(id: string | null): Promise<boolean>;
}

const isInside = (dir: string, path: string) => path.startsWith(dir + sep);

async function load(dir: string, id: string): Promise<PackEntry> {
  try {
    const raw = JSON.parse(await readFile(join(dir, id, "pack.json"), "utf8"));
    const parsed = AssetPack.safeParse(raw);
    return parsed.success
      ? { id, pack: parsed.data }
      : { id, error: z.prettifyError(parsed.error) };
  } catch (e) {
    return { id, error: e instanceof Error ? e.message : String(e) };
  }
}

/** `store` keeps the active pack id (settings); `onChange` tells the overlays to reload. */
export async function createPacks(
  dir: string,
  store: { get(): Promise<unknown>; set(id: string | null): Promise<void> } = {
    get: async () => null,
    set: async () => {},
  },
  onChange: () => void = () => {},
): Promise<Packs> {
  let active: { id: string; pack: AssetPack } | undefined;
  const select = async (id: unknown) => {
    const entry = PackId.safeParse(id).success ? await load(dir, id as string) : undefined;
    active = entry?.pack ? { id: entry.id, pack: entry.pack } : undefined;
    return entry;
  };
  await select(await store.get());
  return {
    dir,
    async list() {
      const dirs = await readdir(dir, { withFileTypes: true }).catch(() => []);
      const ids = dirs
        .filter((d) => d.isDirectory() && PackId.safeParse(d.name).success)
        .map((d) => d.name)
        .sort();
      if (active) await select(active.id);
      return Promise.all(ids.map((id) => load(dir, id)));
    },
    active: () => active,
    async setActive(id) {
      if (id !== null && !(await select(id))?.pack) return false;
      if (id === null) active = undefined;
      await store.set(id);
      onChange();
      return true;
    },
  };
}

/**
 * `GET /assets/<pack>/<path>`: a file of the allowed types inside the pack folder. Everything else
 * is a 404: `..` or empty segments (also percent-encoded), encoded slashes or backslashes, drive
 * letters, NUL, other types, and symlinks that resolve outside the pack. A single segment
 * (`/assets/index-abc.js`) falls through to the dashboard build, whose Vite assets live there.
 */
export function assetRoutes(packs: Pick<Packs, "dir">) {
  return new Hono().get("/*", async (c, next) => {
    const path = new URL(c.req.url).pathname.replace(/^\/assets\//, "");
    let parts: string[];
    try {
      parts = path.split("/").map(decodeURIComponent);
    } catch {
      return c.notFound();
    }
    if (parts.length < 2) return next();
    const [id, ...rest] = parts;
    const name = rest.at(-1) ?? "";
    const type =
      PACK_FILE_TYPES[name.split(".").pop()?.toLowerCase() as keyof typeof PACK_FILE_TYPES];
    if (
      !PackId.safeParse(id).success ||
      !type ||
      rest.some((p) => p === "" || p === "." || p === ".." || /[/\\:\0]/.test(p))
    )
      return c.notFound();
    try {
      // Both resolved, so a symlinked file, folder or pack can't lead outside.
      const root = await realpath(packs.dir);
      const base = await realpath(join(root, id as string));
      const file = await realpath(join(base, ...rest));
      if (!isInside(root, base) || !isInside(base, file) || !(await stat(file)).isFile())
        return c.notFound();
      // ponytail: whole file in memory and no Range; alert clips are small. Stream it if seeking
      // or long videos need it.
      return c.body(new Uint8Array(await readFile(file)), 200, {
        "Content-Type": type,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-cache",
        "Cross-Origin-Resource-Policy": "same-origin",
      });
    } catch {
      return c.notFound();
    }
  });
}

/** `/api/packs`: the installed packs and the active one. */
export function packRoutes(packs: Packs) {
  return new Hono()
    .get("/", async (c) => {
      const list = await packs.list();
      return c.json({ dir: packs.dir, active: packs.active()?.id ?? null, packs: list });
    })
    .put("/active", async (c) => {
      const body = z
        .object({ id: PackId.nullable() })
        .safeParse(await c.req.json().catch(() => undefined));
      if (!body.success || !(await packs.setActive(body.data.id)))
        return c.json({ error: "invalid_pack" }, 400);
      return new Response(null, { status: 204 });
    });
}
