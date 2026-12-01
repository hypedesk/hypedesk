// SPDX-License-Identifier: MIT
import { expect, test } from "vitest";
import { z } from "zod";
import {
  createWidgetRegistry,
  defineWidget,
  platformValues,
  resolveSettings,
  settingsJsonSchema,
} from "../src/index.ts";

const base = {
  name: "Test",
  description: "A test widget",
  icon: "box",
  category: "utility" as const,
  settingsSchema: z.object({
    platforms: z.array(z.enum(platformValues)),
    label: z.string().max(20),
  }),
  defaultSettings: { platforms: [...platformValues], label: "Viewers" },
  component: () => null,
};

test("defineWidget accepts a valid definition and returns it", () => {
  const def = { id: "community.goal-bar", ...base };
  expect(defineWidget(def)).toBe(def);
});

test("defineWidget rejects a malformed id", () => {
  for (const id of ["chat", "Core.Chat", "core.", "core.chat bar", ".chat"]) {
    expect(() => defineWidget({ id, ...base }), id).toThrow(/id/);
  }
});

test("defineWidget rejects defaults that fail the settings schema", () => {
  expect(() =>
    defineWidget({
      id: "core.x",
      ...base,
      defaultSettings: { platforms: [], label: "x".repeat(21) },
    }),
  ).toThrow(/defaultSettings/);
});

test("settingsJsonSchema publishes the zod settings as JSON Schema", () => {
  const schema = settingsJsonSchema(defineWidget({ id: "core.x", ...base }));
  expect(schema.type).toBe("object");
  expect(schema.properties).toHaveProperty("label", { type: "string", maxLength: 20 });
});

test("resolveSettings fills stored partial settings with defaults and validates them", () => {
  const def = defineWidget({ id: "core.x", ...base });
  expect(resolveSettings(def, {})).toEqual(base.defaultSettings);
  expect(resolveSettings(def, undefined)).toEqual(base.defaultSettings);
  expect(resolveSettings(def, { platforms: ["tiktok"] })).toEqual({
    platforms: ["tiktok"],
    label: "Viewers",
  });
  expect(() => resolveSettings(def, { platforms: ["myspace"] })).toThrow();
});

test("registry registers, looks up and lists definitions; duplicate ids throw", () => {
  const registry = createWidgetRegistry();
  const a = defineWidget({ id: "core.a", ...base });
  const b = defineWidget({ id: "core.b", ...base });
  registry.register(a);
  registry.register(b);
  expect(registry.get("core.a")).toBe(a);
  expect(registry.get("core.zzz")).toBeUndefined();
  expect(registry.list()).toEqual([a, b]);
  expect(() => registry.register(a)).toThrow(/core\.a/);
});
