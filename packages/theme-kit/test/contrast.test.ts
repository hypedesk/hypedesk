// SPDX-License-Identifier: MIT
// Contrast targets of the official themes (#70, WCAG 2.x relative luminance).
import { expect, test } from "vitest";
import {
  contrastRatio,
  highContrast,
  neutral,
  neutralLight,
  type Theme,
  toCssVariables,
  validateTheme,
} from "../src/index.ts";

/** Flattens a #RRGGBBAA color over an opaque backdrop. */
const over = (color: string, backdrop: string) => {
  const a = color.length === 9 ? Number.parseInt(color.slice(7), 16) / 255 : 1;
  const mix = (i: number) => {
    const c = Number.parseInt(color.slice(i, i + 2), 16);
    const b = Number.parseInt(backdrop.slice(i, i + 2), 16);
    return Math.round(c * a + b * (1 - a))
      .toString(16)
      .padStart(2, "0");
  };
  return `#${mix(1)}${mix(3)}${mix(5)}`;
};

const ALL_ACCENTS = ["accent", "danger", "warning", "success"];

type Pair = [label: string, fg: string, bg: string, min: number];

function pairs(theme: Theme, primary: number, others: number, accents: string[]): Pair[] {
  const v = toCssVariables(theme);
  const bgs = ["app", "panel", "panel-header", "hover"].map((k) => v[`--color-bg-${k}`] as string);
  const fgs: [string, number][] = [
    ["text-primary", primary],
    ["text-secondary", others],
  ];
  for (const k of accents) fgs.push([k, others]);
  const list: Pair[] = fgs.flatMap(([k, min]) =>
    bgs.map((bg): Pair => [`${k} on ${bg}`, v[`--color-${k}`] as string, bg, min]),
  );
  if (accents.includes("accent")) {
    const accent = v["--color-accent"] as string;
    list.push(["on-accent on accent", v["--color-on-accent"] as string, accent, others]);
  }
  // Overlays sit on whatever the stream shows: check the message box over black and white.
  for (const backdrop of ["#000000", "#FFFFFF"]) {
    const box = over(v["--color-overlay-message-bg"] as string, backdrop);
    list.push([`overlay text over ${backdrop}`, v["--color-overlay-text"] as string, box, primary]);
  }
  return list;
}

const cases: [string, Theme, Pair[]][] = [
  // Neutral's accent is text too (links, badges, pressed buttons: #339); its status colors are not yet.
  ["Neutral (AA text)", neutral, pairs(neutral, 4.5, 4.5, ["accent"])],
  ["Neutral Light", neutralLight, pairs(neutralLight, 7, 4.5, ALL_ACCENTS)],
  ["High Contrast", highContrast, pairs(highContrast, 7, 4.5, ALL_ACCENTS)],
];

test.each(cases)("%s meets its contrast targets", (_, theme, list) => {
  expect(validateTheme(theme).ok).toBe(true);
  const failing = list
    .map(([label, fg, bg, min]) => ({ label, ratio: contrastRatio(fg, bg), min }))
    .filter((p) => p.ratio < p.min)
    .map((p) => `${p.label}: ${p.ratio.toFixed(2)} < ${p.min}`);
  expect(failing).toEqual([]);
});

test("contrastRatio follows WCAG", () => {
  expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21);
  expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21);
  expect(contrastRatio("#777777", "#777777")).toBe(1);
  expect(contrastRatio("#767676", "#FFFFFF")).toBeCloseTo(4.54, 2);
});

test("Neutral Light is light; text on accent is derived per theme", () => {
  expect(neutralLight.mode).toBe("light");
  // High Contrast's bright accent needs dark text; Neutral Light's dark accent needs light text.
  expect(toCssVariables(highContrast)["--color-on-accent"]).toBe(highContrast.tokens.bg.app);
  expect(toCssVariables(neutralLight)["--color-on-accent"]).toBe(neutralLight.tokens.bg.app);
});
