// SPDX-License-Identifier: AGPL-3.0-only
// Every app's locales must carry the same keys and placeholders as its English source (#37).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const appsDir = join(import.meta.dirname, "../../apps");
const apps = readdirSync(appsDir).filter((app) => {
  try {
    return readdirSync(join(appsDir, app, "src/locales")).length > 0;
  } catch {
    return false;
  }
});

/** "key" → sorted placeholders, for every leaf string. */
function flatten(value: unknown, prefix = "", out: Record<string, string> = {}) {
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") {
      out[key] = [...v.matchAll(/{{\s*-?\s*(\w+)[^}]*}}/g)]
        .map((m) => m[1])
        .sort()
        .join(",");
    } else flatten(v, key, out);
  }
  return out;
}

const load = (app: string, lng: string) =>
  flatten(JSON.parse(readFileSync(join(appsDir, app, "src/locales", `${lng}.json`), "utf8")));

test("dashboard and overlays have locales", () => {
  expect(apps).toEqual(expect.arrayContaining(["dashboard", "overlays"]));
});

test.each(apps)("%s: every locale matches en.json keys and placeholders", (app) => {
  const en = load(app, "en");
  for (const file of readdirSync(join(appsDir, app, "src/locales"))) {
    expect(load(app, file.replace(/\.json$/, "")), `${app}/${file}`).toEqual(en);
  }
});
