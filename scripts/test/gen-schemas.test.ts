// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { generateEventTypes, toTs } from "../gen-schemas.ts";

test("generateEventTypes writes a value list for top-level enums and a type per schema", () => {
  const out = generateEventTypes({
    "Platform.schema.json": JSON.stringify({ enum: ["twitch", "kick"] }),
    "Viewer.schema.json": JSON.stringify({
      type: "object",
      properties: { platform: { enum: ["twitch", "kick"] } },
      required: ["platform"],
      additionalProperties: false,
    }),
  });
  expect(out).toContain('export const platformValues = ["twitch", "kick"] as const;');
  expect(out).toContain("export type Platform = (typeof platformValues)[number];");
  expect(out).toContain('export type Viewer = {\n  platform: "twitch" | "kick";\n};');
});

test("toTs rejects keywords it does not understand, so a schema change cannot be silently dropped", () => {
  expect(() => toTs({ type: "string", pattern: "^a" })).toThrow(/pattern/);
  expect(() => toTs({ type: "object", properties: {} })).toThrow(/additionalProperties/);
  expect(() =>
    toTs({
      type: "object",
      propertyNames: { type: "string", pattern: "^a" },
      additionalProperties: {},
    }),
  ).toThrow(/pattern/);
});
