// SPDX-License-Identifier: AGPL-3.0-only
// Overlay widget files (BRIEF §6, #308): what an install may contain, read from a folder, a .zip or
// a map of files, with paths that never leave the widget folder (zip-slip) and a size limit.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { MEDIA_TYPES } from "@hypedesk/overlay-runtime";

/** File types a widget may contain, by extension: markup, code, data, media and fonts. */
export const ALLOWED_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  md: "text/plain; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  webm: "video/webm",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
};
// Media fields and the library accept exactly these (fields.ts in overlay-runtime).
for (const ext of Object.values(MEDIA_TYPES).flat())
  if (!ALLOWED_TYPES[ext]) throw new Error(`No content type for .${ext}`);

export const MAX_WIDGET_BYTES = 200 * 1024 * 1024;
export const MAX_WIDGET_FILES = 2000;

export type WidgetFiles = Map<string, Buffer>;

export class WidgetFileError extends Error {
  constructor(
    readonly code: "invalid_path" | "file_type" | "too_large" | "invalid_zip" | "not_found",
    readonly path?: string,
  ) {
    super(path ? `${code}: ${path}` : code);
  }
}

export const extension = (path: string) => /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? "";

/**
 * A relative path that stays inside its folder: forward slashes, no `..`, `.`, empty segments,
 * drive letters, backslashes or control characters.
 */
export function safePath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= 260 &&
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are refused on purpose
    !/[\\:\0-\x1f]/.test(path) &&
    path.split("/").every((s) => s !== "" && s !== "." && s !== "..")
  );
}

// Archive and OS litter: skipped, not refused.
const junk = (path: string) =>
  path.startsWith("__MACOSX/") || path.split("/").some((s) => s.startsWith("."));

/** Checks every path, type and the total size; strips a single wrapping folder (`my-widget/…`). */
export function checkFiles(input: Iterable<[string, Buffer]>): WidgetFiles {
  const files: WidgetFiles = new Map();
  let total = 0;
  for (const [path, data] of input) {
    if (!safePath(path)) throw new WidgetFileError("invalid_path", path);
    if (junk(path)) continue;
    if (!ALLOWED_TYPES[extension(path)]) throw new WidgetFileError("file_type", path);
    total += data.length;
    if (total > MAX_WIDGET_BYTES || files.size >= MAX_WIDGET_FILES)
      throw new WidgetFileError("too_large");
    files.set(path, data);
  }
  if (files.has("widget.json")) return files;
  const roots = new Set([...files.keys()].map((p) => p.split("/")[0]));
  const [root = ""] = roots;
  if (roots.size !== 1 || !files.has(`${root}/widget.json`)) return files;
  return new Map([...files].map(([p, d]) => [p.slice(root.length + 1), d]));
}

/** Files of a folder on disk; symbolic links are refused, so nothing outside it is read. */
export function readFolder(dir: string): WidgetFiles {
  const out: [string, Buffer][] = [];
  let total = 0;
  const walk = (rel: string) => {
    for (const name of readdirSync(join(dir, rel))) {
      const path = rel ? `${rel}/${name}` : name;
      const stat = lstatSync(join(dir, path));
      if (stat.isSymbolicLink()) throw new WidgetFileError("invalid_path", path);
      if (stat.isDirectory()) {
        walk(path);
        continue;
      }
      total += stat.size;
      if (total > MAX_WIDGET_BYTES || out.length >= MAX_WIDGET_FILES)
        throw new WidgetFileError("too_large");
      out.push([path, readFileSync(join(dir, path))]);
    }
  };
  walk("");
  return checkFiles(out);
}

/**
 * Entries of a .zip (stored or deflated). Sizes come from the central directory and are checked
 * before inflating, and each inflate is capped, so a zip bomb fails early. No ZIP64, no encryption.
 */
export function readZip(zip: Buffer): WidgetFiles {
  const bad = () => new WidgetFileError("invalid_zip");
  // End of central directory: the last signature within the trailing comment's maximum length.
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--)
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw bad();
  const count = zip.readUInt16LE(eocd + 10);
  let at = zip.readUInt32LE(eocd + 16);
  if (count > MAX_WIDGET_FILES * 2) throw new WidgetFileError("too_large");
  const out: [string, Buffer][] = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== 0x02014b50) throw bad();
    const flags = zip.readUInt16LE(at + 8);
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const length = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const extra = zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extra;
    if (name.endsWith("/")) continue;
    if (flags & 1 || (method !== 0 && method !== 8) || size === 0xffffffff) throw bad();
    total += length;
    if (total > MAX_WIDGET_BYTES) throw new WidgetFileError("too_large");
    if (local + 30 > zip.length || zip.readUInt32LE(local) !== 0x04034b50) throw bad();
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    if (start + size > zip.length) throw bad();
    const raw = zip.subarray(start, start + size);
    let data: Buffer;
    try {
      // maxOutputLength 0 throws, so an empty compressed file needs 1; the length check below stays (#518).
      data =
        method === 0
          ? Buffer.from(raw)
          : inflateRawSync(raw, { maxOutputLength: Math.max(1, length) });
    } catch {
      throw bad();
    }
    if (data.length !== length) throw bad();
    out.push([name, data]);
  }
  return checkFiles(out);
}
