// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { generateEventTypes, outFile, toTs } from "../scripts/generate-types.ts";

test("src/generated/events.ts is up to date (run `bun run --filter @hypedesk/widget-sdk types`)", () => {
  expect(readFileSync(outFile, "utf8")).toBe(generateEventTypes());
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
