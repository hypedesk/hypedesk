// SPDX-License-Identifier: AGPL-3.0-only
// Guard (#274): the core refuses any non-GET request that is not JSON (415 json_required, its
// CSRF guard), so every fetch init with a `method` must send `content-type: application/json`.
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const SRC = new URL("../src/", import.meta.url);

test("every dashboard request with a method sends a JSON content-type", () => {
  const missing: string[] = [];
  for (const file of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(file)) continue;
    const lines = readFileSync(new URL(file, SRC), "utf8").split("\n");
    lines.forEach((line, i) => {
      // ponytail: a line scan of fetch inits (`method: "POST"` / `method,`); a shared API helper
      // would make this a type check.
      if (/^\s*method[,:]|[{,]\s*method: "/.test(line) && !/"GET"/.test(line))
        if (!lines.slice(i, i + 6).some((l) => l.includes("application/json")))
          missing.push(`${file}:${i + 1}`);
    });
  }
  expect(missing).toEqual([]);
});
