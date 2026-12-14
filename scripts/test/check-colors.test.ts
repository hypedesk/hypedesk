// SPDX-License-Identifier: AGPL-3.0-only

import { highContrast, neutral, neutralLight } from "@hypedesk/theme-kit";
import { describe, expect, it } from "vitest";
import { checkFiles, checkThemeContrast, findColors, isWidgetFile } from "../check-colors.ts";

describe("isWidgetFile", () => {
  it.each([
    "apps/dashboard/src/features/panel/widgets/chat/Chat.tsx",
    "apps/dashboard/src/features/panel/widgets/chat/chat.css",
    "packages/widget-sdk/examples/hello/index.html",
    "packages/widget-sdk/examples/hello/widget.jsx",
    "packages/widget-sdk/examples/hello/widget.mjs",
  ])("checks %s", (path) => {
    expect(isWidgetFile(path)).toBe(true);
  });

  it.each([
    "packages/theme-kit/src/neutral.ts",
    "apps/dashboard/src/app/App.tsx",
    "apps/core/src/index.ts",
    "packages/widget-sdk/src/index.ts",
    "themes/neutral.json",
  ])("skips %s", (path) => {
    expect(isWidgetFile(path)).toBe(false);
  });
});

describe("findColors", () => {
  it.each([
    ["color: #fff;", "#fff"],
    ["color: #FFFA;", "#FFFA"],
    ['const c = "#1B1C20";', "#1B1C20"],
    ["background: #3b82f680;", "#3b82f680"],
    ["className='bg-[#9146FF]'", "#9146FF"],
    ["color: rgb(0 0 0);", "rgb("],
    ["color: rgba(0, 0, 0, .5);", "rgba("],
    ["color: hsl(210 40% 50%);", "hsl("],
    ["color: HSLA(210, 40%, 50%, 1);", "HSLA("],
    ["color: hwb(0 0% 0%);", "hwb("],
    ["color: lab(50% 40 59);", "lab("],
    ["color: lch(50% 40 59);", "lch("],
    ["color: oklab(0.5 0.1 0.1);", "oklab("],
    ["color: oklch(0.7 0.1 250);", "oklch("],
    ["color: red;", "red"],
    ["border: 1px solid black;", "black"],
    ["background-color: White}", "White"],
    ['style={{ backgroundColor: "blue" }}', "blue"],
    ["<rect fill='green' />", "green"],
    ['<div style="color: gray">', "gray"],
    ['<div className="text-white p-2">', "text-white"],
    ['cn("hover:bg-red-500/50")', "bg-red-500"],
    ["class='border-slate-700'", "border-slate-700"],
  ])("flags %s", (line, match) => {
    expect(findColors(line)).toEqual([{ line: 1, match }]);
  });

  it.each([
    "color: var(--text-primary);",
    "background: var(--color-red);",
    "fill: currentColor;",
    "background: transparent;",
    "color: inherit;",
    "stroke: none;",
    "&#169; HypeDesk",
    "#app { display: grid; }",
    "class Store { #cache = new Map(); }",
    "const red = theme.platform.tiktok;",
    "const label = 'Black Friday';",
    "export function rgbToHex() {}",
    "fill: #9146FF; /* hardcoded-color-ok: official Twitch logo */",
    '<path fill="#FE2C55" d="M0 0" /> <!-- hardcoded-color-ok: external TikTok SVG -->',
    "<div className='text-sm bg-panel text-primary'>",
    "<div className='border-accent'>",
  ])("allows %s", (line) => {
    expect(findColors(line)).toEqual([]);
  });

  it.each([
    "color: #fff; /* hardcoded-color-ok */",
    "color: #fff; /* hardcoded-color-ok: */",
    "color: #fff; // hardcoded-color-ok:   ",
    "color: var(--accent); /* hardcoded-color-ok */",
  ])("rejects an exception without a reason: %s", (line) => {
    expect(findColors(line)).toEqual([{ line: 1, match: "hardcoded-color-ok" }]);
  });

  it("reports every color with its line number", () => {
    expect(findColors("a {\n  color: #000;\n  border: 1px solid rgb(1 2 3);\n}\n")).toEqual([
      { line: 2, match: "#000" },
      { line: 3, match: "rgb(" },
    ]);
  });
});

describe("checkFiles", () => {
  const read = (files: Record<string, string>) => (path: string) => files[path] ?? "";

  it("reports colors only in widget files", () => {
    const files = {
      "apps/dashboard/src/features/panel/widgets/chat.css":
        "/* SPDX */\n.msg { color: #E4E5E7; }\n",
      "packages/theme-kit/src/neutral.ts": 'export const accent = "#3B82F6";\n',
      "apps/dashboard/src/features/panel/widgets/chat/Chat.tsx": "<p className='text-primary' />\n",
    };
    expect(checkFiles(Object.keys(files), read(files))).toEqual([
      'apps/dashboard/src/features/panel/widgets/chat.css:2: hardcoded color "#E4E5E7"; use a theme token (var(--…))',
    ]);
  });

  it("explains how to fix an exception without a reason", () => {
    const files = {
      "apps/dashboard/src/features/panel/widgets/logo.css":
        ".logo { fill: #fff; } /* hardcoded-color-ok */\n",
    };
    expect(checkFiles(Object.keys(files), read(files))).toEqual([
      'apps/dashboard/src/features/panel/widgets/logo.css:1: "hardcoded-color-ok" needs a reason: "hardcoded-color-ok: <why>"',
    ]);
  });
});

describe("checkThemeContrast", () => {
  it("passes the official themes", () => {
    expect(checkThemeContrast([neutral, neutralLight, highContrast])).toEqual([]);
  });

  it("flags text tokens under 4.5:1 on any background", () => {
    const dim = { ...neutral, tokens: { ...neutral.tokens, accent: "#3B82F6" } };
    expect(checkThemeContrast([dim])).toEqual([
      "Neutral: accent #3B82F6 on bg-panel #24262B is 4.12:1 (needs 4.5)",
      "Neutral: accent #3B82F6 on bg-panel-header #2C2F35 is 3.65:1 (needs 4.5)",
      "Neutral: accent #3B82F6 on bg-hover #31343B is 3.39:1 (needs 4.5)",
    ]);
  });

  it("flags status colors used as text (#363)", () => {
    const dim = { ...neutral, tokens: { ...neutral.tokens, danger: "#E5484D" } };
    expect(checkThemeContrast([dim])).toEqual([
      "Neutral: danger #E5484D on bg-app #1B1C20 is 4.35:1 (needs 4.5)",
      "Neutral: danger #E5484D on bg-panel #24262B is 3.87:1 (needs 4.5)",
      "Neutral: danger #E5484D on bg-panel-header #2C2F35 is 3.43:1 (needs 4.5)",
      "Neutral: danger #E5484D on bg-hover #31343B is 3.18:1 (needs 4.5)",
    ]);
  });
});
