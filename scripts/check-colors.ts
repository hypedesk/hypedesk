// SPDX-License-Identifier: AGPL-3.0-only
// Rejects hardcoded colors in widget code and styles: widgets only use theme tokens (BRIEF §6).
// Also checks that the official themes' text tokens read at 4.5:1 on every background (#339, #363).
// Usage: bun scripts/check-colors.ts
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  contrastRatio,
  highContrast,
  neutral,
  neutralLight,
  type Theme,
  toCssVariables,
} from "@hypedesk/theme-kit";

// packages/theme-kit defines the tokens, so it is deliberately out of scope.
const WIDGETS =
  /^(apps\/dashboard\/src\/widgets|apps\/overlays\/src|packages\/widget-sdk\/examples)\/.*\.(tsx?|jsx?|mjs|css|html)$/;
const IGNORE = "hardcoded-color-ok";
// The exception must say why: "hardcoded-color-ok: official Twitch logo".
const IGNORE_WITH_REASON = /hardcoded-color-ok:\s*\w/;

const NAMED =
  "black|white|red|green|blue|yellow|orange|purple|pink|brown|gray|grey|silver|gold|maroon|olive|lime|aqua|teal|navy|fuchsia|cyan|magenta|indigo|violet";
const PALETTE =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const PATTERNS = [
  // Hex, but not HTML entities (&#169;), CSS ids (#app) or private fields (#cache).
  /(?<![&\w])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi,
  /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi,
  // A named color as the value of a color-ish CSS property, inline style or JSX/SVG attribute.
  new RegExp(
    `[\\w-]*(?:color|background|border|outline|fill|stroke|shadow)[\\w-]*\\s*[:=]\\s*["'\`]?[^;\\n"'\`{}]*?(?<![\\w-])(${NAMED})(?![\\w-])`,
    "gi",
  ),
  // Tailwind palette classes (bg-red-500, text-white); theme classes (text-primary) pass.
  new RegExp(
    `(?<![\\w-])(?:bg|text|border|ring|outline|fill|stroke|from|via|to|divide|accent|caret|decoration|shadow|placeholder)-(?:black|white|(?:${PALETTE})-\\d{2,3})(?![\\w-])`,
    "g",
  ),
];

export const isWidgetFile = (path: string): boolean => WIDGETS.test(path);

export function findColors(text: string): { line: number; match: string }[] {
  const found: { line: number; match: string }[] = [];
  text.split("\n").forEach((content, i) => {
    if (content.includes(IGNORE)) {
      if (!IGNORE_WITH_REASON.test(content)) found.push({ line: i + 1, match: IGNORE });
      return;
    }
    for (const pattern of PATTERNS) {
      for (const m of content.matchAll(pattern)) found.push({ line: i + 1, match: m[1] ?? m[0] });
    }
  });
  return found;
}

export function checkFiles(paths: string[], read: (path: string) => string): string[] {
  return paths
    .filter(isWidgetFile)
    .flatMap((path) =>
      findColors(read(path)).map(({ line, match }) =>
        match === IGNORE
          ? `${path}:${line}: "${IGNORE}" needs a reason: "${IGNORE}: <why>"`
          : `${path}:${line}: hardcoded color "${match}"; use a theme token (var(--…))`,
      ),
    );
}

// Status colors are text too: inline errors, role="alert" messages, status labels (#363).
const TEXT_TOKENS = ["text-primary", "text-secondary", "accent", "danger", "warning", "success"];
const BACKGROUNDS = ["bg-app", "bg-panel", "bg-panel-header", "bg-hover"];

/** Text tokens (primary, secondary, accent and status colors) under WCAG AA 4.5:1 on any background. */
export function checkThemeContrast(themes: Theme[]): string[] {
  return themes.flatMap((theme) => {
    const v = toCssVariables(theme);
    return TEXT_TOKENS.flatMap((fg) =>
      BACKGROUNDS.flatMap((bg) => {
        const [a, b] = [v[`--color-${fg}`] as string, v[`--color-${bg}`] as string];
        const ratio = contrastRatio(a, b);
        return ratio < 4.5
          ? [`${theme.name}: ${fg} ${a} on ${bg} ${b} is ${ratio.toFixed(2)}:1 (needs 4.5)`]
          : [];
      }),
    );
  });
}

if (import.meta.main) {
  // Tracked plus new untracked files, honouring .gitignore.
  const paths = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter((path) => path && existsSync(path)); // skip deleted-but-staged files
  const errors = [
    ...checkFiles(paths, (path) => readFileSync(path, "utf8")),
    ...checkThemeContrast([neutral, neutralLight, highContrast]),
  ];
  for (const error of errors) console.error(error);
  if (errors.length > 0) process.exit(1);
  console.log("No hardcoded colors in widgets; theme text tokens meet 4.5:1");
}
