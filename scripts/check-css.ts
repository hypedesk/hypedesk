// SPDX-License-Identifier: AGPL-3.0-only
// Dashboard CSS rules (#482): spacing uses the theme's --spacing token, and a selector lives in one file.
// Hand-written px in gap/padding/margin fails in widget CSS and warns elsewhere; 1px (hairlines) is allowed.
// Usage: bun scripts/check-css.ts
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const DASHBOARD_CSS = /^apps\/dashboard\/src\/.*\.css$/;
const WIDGET_CSS = /^apps\/dashboard\/src\/features\/panel\/widgets\//;
const SPACING_PX = /(?<![\w-])(?:gap|padding|margin)[\w-]*\s*:([^;}]*)/g;

/** gap/padding/margin declarations with a px value other than 1px. */
export function findSpacingPx(css: string): { line: number; match: string }[] {
  return css
    .split("\n")
    .flatMap((content, i) =>
      [...content.matchAll(SPACING_PX)]
        .filter((m) => [...(m[1] ?? "").matchAll(/(\d*\.?\d+)px/g)].some((px) => px[1] !== "1"))
        .map((m) => ({ line: i + 1, match: m[0].trim() })),
    );
}

/** Selectors (with a class) of every rule, outside @-rule preludes; comments stripped. */
export function selectors(css: string): string[] {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...code.matchAll(/([^{};]+)\{/g)]
    .map((m) => (m[1] ?? "").trim())
    .filter((prelude) => !prelude.startsWith("@"))
    .flatMap((prelude) => prelude.split(","))
    .map((s) => s.trim().replace(/\s+/g, " "))
    .filter((s) => s.includes("."));
}

export function checkCss(
  paths: string[],
  read: (path: string) => string,
): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const owner = new Map<string, string>();
  for (const path of paths.filter((p) => DASHBOARD_CSS.test(p))) {
    const css = read(path);
    for (const { line, match } of findSpacingPx(css)) {
      (WIDGET_CSS.test(path) ? errors : warnings).push(
        `${path}:${line}: "${match}"; use calc(var(--spacing) * N)`,
      );
    }
    for (const selector of new Set(selectors(css))) {
      const first = owner.get(selector);
      if (first) errors.push(`${path}: "${selector}" is also defined in ${first}`);
      else owner.set(selector, path);
    }
  }
  return { errors, warnings };
}

if (import.meta.main) {
  const paths = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter((path) => path && existsSync(path));
  const { errors, warnings } = checkCss(paths, (path) => readFileSync(path, "utf8"));
  for (const warning of warnings) console.warn(`warning: ${warning}`);
  for (const error of errors) console.error(error);
  if (errors.length > 0) process.exit(1);
  console.log("Widget CSS spacing uses --spacing; no selector is defined in two CSS files");
}
