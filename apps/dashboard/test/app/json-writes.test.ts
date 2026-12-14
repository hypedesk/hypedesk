// SPDX-License-Identifier: AGPL-3.0-only
// Guard (#274): the core refuses any non-GET request that is not JSON (415 json_required, its
// CSRF guard), so every fetch init that sets a `method` must send `content-type: application/json`.
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

// ponytail: a line scan, not a parser. A `method` property (quoted verb, variable, shorthand or
// spread init) needs `application/json` within a few lines around it. Replace with one shared
// JSON fetch helper (and forbid raw writes) once #275's button migration has landed.
const METHOD = new RegExp(
  [
    /\bmethod\s*:\s*(['"`]\w+['"`]|[a-z_$][\w$.]*)/, // method: "POST" | 'PUT' | verb
    /(?<!\$)\{\s*method\s*[,}]|,\s*method\s*\}/, // { method, ... } | { ..., method }
    /^\s*method\s*,?\s*$/, // shorthand on its own line
    /\.\.\.\s*init\b/, // a spread init
  ]
    .map((r) => r.source)
    .join("|"),
);
const TYPE = /\bmethod\s*:\s*(string\b|['"`]GET['"`])/;
/** The JSON header sits in the branch taken only when there is a body (#445). */
const BODY_ONLY = /\bbody\s*===\s*undefined[\s\S]*application\/json/;

/** The 1-based lines of `source` that set a method without a JSON content-type nearby. */
function jsonlessWrites(source: string): number[] {
  const lines = source.split("\n");
  return lines.flatMap((line, i) => {
    const near = lines.slice(Math.max(0, i - 3), i + 7).join("\n");
    return METHOD.test(line) &&
      !TYPE.test(line) &&
      (!near.includes("application/json") || BODY_ONLY.test(near))
      ? [i + 1]
      : [];
  });
}

test("the scan catches the ways a write is spelled", () => {
  const bad = [
    `fetch(u, { method: "POST" })`,
    `fetch(u, { method: 'DELETE' })`,
    "fetch(u, { method: `PUT` })",
    `fetch(u, { method: verb, body })`,
    `fetch(u, { method })`,
    `fetch(u, {\n  method,\n  body,\n})`,
    `fetch(u, { ...init })`,
    // #445: the JSON header only when there is a body, so a bodiless DELETE is refused.
    `fetch(u, {\n  method,\n  ...(body === undefined\n    ? {}\n    : { headers: { "content-type": "application/json" }, body }),\n})`,
  ];
  for (const src of bad) expect(jsonlessWrites(src), src).not.toEqual([]);
  const good = [
    `fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })`,
    `fetch(u, {\n  method,\n  headers: { 'content-type': 'application/json' },\n})`,
    `fetch(u, { method: "GET" })`,
    `const call = async (method: string, path: string) => {}`,
  ];
  for (const src of good) expect(jsonlessWrites(src), src).toEqual([]);
});

test("every dashboard request with a method sends a JSON content-type", () => {
  const src = new URL("../../src/", import.meta.url);
  const missing = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file))
    .flatMap((file) =>
      jsonlessWrites(readFileSync(new URL(file, src), "utf8")).map((n) => `${file}:${n}`),
    );
  expect(missing).toEqual([]);
});
