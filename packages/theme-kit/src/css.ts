// SPDX-License-Identifier: MIT
// Theme tokens → CSS variables in Tailwind v4 namespaces (issue #35).
import { contrastRatio } from "./contrast.ts";
import { neutral } from "./neutral.ts";
import type { Theme } from "./schema.ts";

const SANS = "ui-sans-serif, system-ui, sans-serif";
const MONO = "ui-monospace, monospace";
const SPACING = { compact: "0.25rem", comfortable: "0.3125rem" };

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const family = (name: string, fallback: string) => `"${name}", ${fallback}`;

/** CSS variables for a theme; tokens it leaves out come from Neutral. */
export function toCssVariables(theme: Theme): Record<string, string> {
  const n = neutral.tokens;
  const t = theme.tokens;
  const bg = { ...n.bg, ...t.bg };
  const overlay = { ...n.overlay, ...t.overlay };
  const font = { ...n.font, ...t.font };
  const radius = { ...n.radius, ...t.radius };
  const accent = t.accent ?? n.accent;
  const textPrimary = t.text?.primary ?? n.text.primary;
  // Text on accent fills (primary buttons): whichever of text.primary and bg.app reads better.
  const onAccent =
    contrastRatio(textPrimary, accent) >= contrastRatio(bg.app, accent) ? textPrimary : bg.app;
  const colors: Record<string, string> = {
    ...Object.fromEntries(Object.entries(bg).map(([k, v]) => [`bg-${kebab(k)}`, v])),
    "border-default": t.border?.default ?? n.border.default,
    "text-primary": textPrimary,
    "text-secondary": t.text?.secondary ?? n.text.secondary,
    accent,
    "on-accent": onAccent,
    danger: t.danger ?? n.danger,
    warning: t.warning ?? n.warning,
    success: t.success ?? n.success,
    ...Object.fromEntries(
      Object.entries({ ...n.platform, ...t.platform }).map(([k, v]) => [`platform-${k}`, v]),
    ),
    "overlay-bg": overlay.bg,
    "overlay-message-bg": overlay.messageBg,
    "overlay-text": overlay.text,
  };
  return {
    ...Object.fromEntries(Object.entries(colors).map(([k, v]) => [`--color-${k}`, v])),
    "--font-ui": family(font.ui, SANS),
    "--font-mono": family(font.mono, MONO),
    "--font-overlay": family(overlay.font, SANS),
    "--radius-panel": `${radius.panel}px`,
    "--radius-control": `${radius.control}px`,
    "--radius-overlay": `${overlay.radius}px`,
    "--text-overlay": `${overlay.fontSize}px`,
    "--spacing": SPACING[t.density ?? n.density],
    "--hd-font-scale": String(font.scale),
  };
}

/**
 * A CSS block with the theme's variables. Use `toCss(neutral, "@theme")` as the Tailwind
 * source, and `toCss(theme)` at runtime to override the same variables on `:root`.
 */
export function toCss(theme: Theme, selector = ":root"): string {
  const lines = Object.entries(toCssVariables(theme)).map(([k, v]) => `  ${k}: ${v};\n`);
  return `${selector} {\n${lines.join("")}}\n`;
}
