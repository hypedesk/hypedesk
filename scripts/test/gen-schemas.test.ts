// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { generateEventTypes, schemaFiles, toTs } from "../gen-schemas.ts";

test("schemas/ gets the event model, the theme and the layout schemas", () => {
  const names = Object.keys(schemaFiles());
  expect(names).toEqual(
    expect.arrayContaining([
      "ChatMessage.schema.json",
      "theme.schema.json",
      "layout.schema.json",
      "widget.schema.json",
      "fields.schema.json",
    ]),
  );
  expect(JSON.parse(schemaFiles()["layout.schema.json"] ?? "{}").required).toEqual([
    "name",
    "widgets",
    "contexts",
  ]);
});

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

test("toTs maps the JSON Schema subset that zod emits", () => {
  expect(
    toTs({
      type: "object",
      properties: {
        a: { type: "string", description: "doc" },
        b: { type: "integer", minimum: 0 },
        c: { type: "array", items: { enum: ["x", "y"] } },
        d: { oneOf: [{ const: "m" }, { type: "boolean" }] },
        raw: {},
      },
      required: ["a", "c"],
      additionalProperties: false,
    }),
  ).toBe(
    '{\n/** doc */\na: string;\nb?: number;\nc: ("x" | "y")[];\nd?: "m" | boolean;\nraw?: unknown;\n}',
  );
});

test("toTs maps a string-keyed record and a type list (Message.params)", () => {
  expect(
    toTs({
      type: "object",
      propertyNames: { type: "string" },
      additionalProperties: { type: ["string", "number"] },
    }),
  ).toBe("Record<string, string | number>");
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
