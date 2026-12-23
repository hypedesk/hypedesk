// SPDX-License-Identifier: AGPL-3.0-only

import { highContrast, neutral, neutralLight } from "@hypedesk/theme-kit";
import { describe, expect, it } from "vitest";
import { checkFiles, checkThemeContrast, findColors } from "../check-colors.ts";

describe("findColors", () => {
  it.each([
    ["color: #fff;", "#fff"],
    ["color: rgba(0, 0, 0, .5);", "rgba("],
    ["border: 1px solid black;", "black"],
    ['<div className="text-white p-2">', "text-white"],
    ["color: #fff; /* hardcoded-color-ok */", "hardcoded-color-ok"],
  ])("flags %s", (line, match) => {
    expect(findColors(line)).toEqual([{ line: 1, match }]);
  });

  it.each([
    "color: var(--text-primary);",
    "fill: currentColor;",
    "&#169; HypeDesk",
    "fill: #9146FF; /* hardcoded-color-ok: official Twitch logo */",
  ])("allows %s", (line) => {
    expect(findColors(line)).toEqual([]);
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
});
