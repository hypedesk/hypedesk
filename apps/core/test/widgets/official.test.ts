// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fieldsSchema, widgetManifest } from "@hypedesk/overlay-runtime";
import { expect, test } from "vitest";
import { WIDGETS_DIR } from "./harness.ts";

// A bundled widget the core refuses to load would be missing from the app.
const official = readdirSync(WIDGETS_DIR).filter((d) =>
  existsSync(`${WIDGETS_DIR}${d}/widget.json`),
);

test.each(official)("official widget %s has a valid manifest and fields", (id) => {
  const read = (f: string) => JSON.parse(readFileSync(`${WIDGETS_DIR}${id}/${f}`, "utf8"));
  expect(widgetManifest.parse(read("widget.json")).id).toBe(id);
  expect(fieldsSchema.safeParse(read("fields.json")).success).toBe(true);
});
