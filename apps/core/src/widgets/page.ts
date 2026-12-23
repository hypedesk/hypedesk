// SPDX-License-Identifier: AGPL-3.0-only
// The page of an overlay widget instance (BRIEF §6, #308): `{{field}}` placeholders filled with the
// instance's settings, escaped for where they land, and the strict CSP of the widget.
import type { FieldData, Fields } from "@hypedesk/overlay-runtime";

export type Context = "html" | "css" | "js";

// `{{name}}`, or `{{name.part}}` for a part of an object value (a `rect`'s `{{box.x}}`).
const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)(?:\.([A-Za-z_][A-Za-z0-9_]*))?\s*\}\}/g;
const hex = (c: string) => c.codePointAt(0)?.toString(16) ?? "0";
const HTML: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
  "`": "&#96;",
};
const ESCAPE: Record<Context, (s: string) => string> = {
  html: (s) => s.replace(/[&<>"'`]/g, (c) => HTML[c] ?? c),
  // Enough for colors, numbers, font names and URLs; anything else becomes a CSS escape, so a value
  // can never close a declaration, a rule or a <style>.
  css: (s) => s.replace(/[^A-Za-z0-9 #%.,()_\-/:+!]/gu, (c) => `\\${hex(c)} `),
  // For use inside a string literal or as a bare number or boolean: quotes, backslashes, `${`,
  // line breaks and `<` become \u escapes. No `u` flag: an astral character must come out as two
  // \uXXXX surrogates, not the invalid `\u1f600` (#518).
  js: (s) => s.replace(/[^A-Za-z0-9 #%.,_\-/:+!]/g, (c) => `\\u${hex(c).padStart(4, "0")}`),
};

const text = (v: unknown) =>
  typeof v === "string" ? v : Array.isArray(v) ? v.join(",") : JSON.stringify(v);

const lookup = (data: FieldData, name: string, part?: string): { value: unknown } | undefined => {
  if (!Object.hasOwn(data, name)) return undefined;
  const value = data[name];
  if (part === undefined) return { value };
  return typeof value === "object" && value !== null && Object.hasOwn(value, part)
    ? { value: (value as Record<string, unknown>)[part] }
    : undefined;
};

/** Replaces `{{name}}` and `{{name.part}}` found in `data`; unknown ones stay as they are. */
export function fill(source: string, data: FieldData, context: Context): string {
  return source.replace(PLACEHOLDER, (match, name: string, part?: string) => {
    const found = lookup(data, name, part);
    return found ? ESCAPE[context](text(found.value)) : match;
  });
}

/** The field names a source's `{{name}}` / `{{name.part}}` placeholders use. */
export const placeholders = (source: string): Set<string> =>
  new Set([...source.matchAll(PLACEHOLDER)].map((m) => m[1] as string));

/** `library:<path>` → the path the widget origin serves the user's media library at. */
export const libraryUrl = (ref: string) =>
  ref.startsWith("library:")
    ? `/library/${ref.slice("library:".length).split("/").map(encodeURIComponent).join("/")}`
    : ref;

/** Media field values as URLs the page can load. */
export function resolveMedia(fields: Fields, data: FieldData): FieldData {
  const out = { ...data };
  for (const [name, f] of Object.entries(fields)) {
    if (!f.type.endsWith("-input")) continue;
    const v = out[name];
    out[name] = Array.isArray(v) ? v.map((r) => libraryUrl(String(r))) : libraryUrl(String(v));
  }
  return out;
}

/**
 * Everything from the widget origin, plus https: images (avatars, emotes, gift images). With the
 * `network` permission, scripts, styles, fonts and media may also come from https:.
 */
export function widgetCsp(network: boolean, host: string): string {
  const web = network ? " https:" : "";
  return [
    "default-src 'none'",
    `script-src 'self'${web}`,
    `style-src 'self' 'unsafe-inline'${web}`,
    "img-src 'self' data: https:",
    `media-src 'self'${web}`,
    `font-src 'self' data:${web}`,
    `connect-src 'self' ws://${host}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

export interface PageInit {
  instance: { id: string; name: string; widgetId: string };
}

/**
 * The served page: the theme's CSS variables, the widget's CSS, the runtime, then its HTML and JS
 * (agreed with #309).
 */
/** `preview`: the editor's session token (#411), so widget.css and widget.js get its draft too. */
export function widgetPage(
  html: string,
  init: PageInit,
  lang = "en",
  theme = "",
  preview?: string,
): string {
  const query = preview === undefined ? "" : `?preview=${encodeURIComponent(preview)}`;
  const json = JSON.stringify(init).replace(/</g, "\\u003c");
  // `<` can never close the <style> early.
  const themeCss = theme.replace(/</g, "\\3c ");
  return `<!doctype html>
<html lang="${ESCAPE.html(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style id="hypedesk-theme">${themeCss}</style>
<link rel="stylesheet" href="widget.css${query}">
<script id="hypedesk-init" type="application/json">${json}</script>
<script src="/runtime.js"></script>
</head>
<body>
${html}
<script src="widget.js${query}"></script>
</body>
</html>
`;
}
