// SPDX-License-Identifier: AGPL-3.0-only
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { jsonSchemaFiles } from "../src/json-schema.ts";

const dir = join(import.meta.dirname, "../../../schemas"); // boundary-ok: checks the committed root schemas/ folder is current

test("schemas/ is up to date (run `bun run --filter @hypedesk/shared schemas`)", () => {
  const files = jsonSchemaFiles();
  // theme- and layout.schema.json come from theme-kit and widget-sdk, which check them themselves.
  const onDisk = readdirSync(dir).filter(
    (f) => f.endsWith(".schema.json") && !["theme.schema.json", "layout.schema.json"].includes(f),
  );
  expect(onDisk.sort()).toEqual(Object.keys(files).sort());
  for (const [name, content] of Object.entries(files)) {
    expect(readFileSync(join(dir, name), "utf8"), name).toBe(content);
  }
});

test("ChatMessage schema is draft 2020-12 with required fields", () => {
  const schema = JSON.parse(jsonSchemaFiles()["ChatMessage.schema.json"] ?? "{}");
  expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
  expect(schema.required).toEqual(
    expect.arrayContaining([
      "id",
      "platform",
      "sourceId",
      "user",
      "text",
      "fragments",
      "timestamp",
    ]),
  );
});
