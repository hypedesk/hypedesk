// SPDX-License-Identifier: AGPL-3.0-only
// The user's media library (#312): `<data dir>/media`, where they copy their packs. Widgets refer
// to a file as `library:<path>` and the widget origin serves it at /library/<path>. This lists the
// files the settings form can pick, by the field type that accepts them.
import { type Dirent, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { MEDIA_TYPES } from "@hypedesk/overlay-runtime";
import { Hono } from "hono";

type MediaType = keyof typeof MEDIA_TYPES;
const BY_EXTENSION = new Map<string, MediaType>(
  Object.entries(MEDIA_TYPES).flatMap(([type, exts]) =>
    exts.map((ext) => [ext, type as MediaType] as const),
  ),
);

export interface MediaFile {
  path: string;
  type: MediaType;
  size: number;
}

/** Media files under `dir`, sorted by path; dot files and symlinks are left out. */
export function listMedia(dir: string): MediaFile[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  } catch {
    return [];
  }
  const files: MediaFile[] = [];
  for (const e of entries) {
    if (!e.isFile()) continue;
    const full = join(e.parentPath, e.name);
    const path = relative(dir, full).split(sep).join("/");
    if (path.split("/").some((s) => s.startsWith("."))) continue;
    const type = BY_EXTENSION.get(e.name.split(".").pop()?.toLowerCase() ?? "");
    if (type) files.push({ path, type, size: statSync(full).size });
  }
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export const mediaRoutes = (dir: string) => new Hono().get("/", (c) => c.json(listMedia(dir)));
