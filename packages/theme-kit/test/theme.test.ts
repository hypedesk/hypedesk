// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { neutral, themeJsonSchema, toCss, validateTheme } from "../src/index.ts";

test("schemas/theme.schema.json is up to date (run `bun run --filter @hypedesk/theme-kit schema`)", () => {
  const onDisk = readFileSync(
    join(import.meta.dirname, "../../../schemas/theme.schema.json"),
    "utf8",
  );
  expect(onDisk).toBe(themeJsonSchema());
});

test("Neutral is valid and carries the brief's tokens", () => {
  const result = validateTheme(neutral);
  expect(result.ok).toBe(true);
  expect(neutral.tokens.bg).toEqual({
    app: "#1B1C20",
    panel: "#24262B",
    panelHeader: "#2C2F35",
    hover: "#31343B",
  });
  expect(neutral.tokens.accent).toBe("#3B82F6");
  expect(neutral.tokens.platform?.twitch).toBe("#9146FF");
  expect(neutral.tokens.overlay?.bg).toBe("#00000000");
});

test("the brief's partial example theme is valid, from a JSON string too", () => {
  const example = {
    $schema: "https://example.com/schemas/theme.schema.json",
    name: "My theme",
    author: "someone",
    mode: "dark",
    tokens: {
      bg: { app: "#1B1C20", panel: "#24262B" },
      accent: "#3B82F6",
      font: { ui: "Inter", mono: "JetBrains Mono", scale: 1.0 },
      radius: { panel: 4 },
      density: "compact",
    },
  };
  expect(validateTheme(example).ok).toBe(true);
  expect(validateTheme(JSON.stringify(example)).ok).toBe(true);
});

test("errors name the path and what is wrong", () => {
  const result = validateTheme({
    name: "Bad",
    mode: "dim",
    tokens: { bg: { app: "red" }, accnet: "#3B82F6", overlay: { fontSize: -1 } },
  });
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.errors).toEqual(
    expect.arrayContaining([
      'tokens.bg.app: expected a hex color like #1B1C20, got "red"',
      expect.stringMatching(/^mode: /),
      expect.stringMatching(/^tokens: .*accnet/),
      expect.stringMatching(/^tokens\.overlay\.fontSize: /),
    ]),
  );
});

test("font names cannot break out of the CSS declaration", () => {
  for (const ui of ['Inter"; color: red', "Inter\\", "a}b"]) {
    const result = validateTheme({ name: "X", mode: "dark", tokens: { font: { ui } } });
    expect(result.ok, ui).toBe(false);
  }
});

test("invalid JSON is reported, not thrown", () => {
  const result = validateTheme("{ nope");
  expect(result).toMatchObject({ ok: false, errors: [expect.stringMatching(/^invalid JSON: /)] });
});

test("toCss emits Tailwind v4 variables, falling back to Neutral", () => {
  const css = toCss({
    name: "Mine",
    mode: "dark",
    tokens: { accent: "#FF00FF", density: "comfortable" },
  });
  expect(css.startsWith(":root {\n")).toBe(true);
  expect(css).toContain("  --color-accent: #FF00FF;\n");
  expect(css).toContain("  --color-bg-panel-header: #2C2F35;\n");
  expect(css).toContain("  --color-platform-tiktok: #FE2C55;\n");
  expect(css).toContain("  --color-overlay-message-bg: #1B1C20CC;\n");
  expect(css).toContain('  --font-ui: "Inter", ui-sans-serif, system-ui, sans-serif;\n');
  expect(css).toContain("  --radius-panel: 4px;\n");
  expect(css).toContain("  --text-overlay: 20px;\n");
  expect(css).toContain("  --spacing: 0.3125rem;\n");
  expect(css).toContain("  --hd-font-scale: 1;\n");
  expect(toCss(neutral, "@theme").startsWith("@theme {\n")).toBe(true);
});
