// SPDX-License-Identifier: AGPL-3.0-only
// Saved Go Live defaults (BRIEF §4 "title/category presets"): the last title and category, offered next time.
// Stored in recordings/golive.json (gitignored). Never holds the token or a stream key.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Category } from "./streamlabs";

export interface GoLivePreset {
  title?: string;
  /** Empty id means "Other". */
  category?: { id: string; name: string };
}

export const OTHER = { id: "", name: "Other" } as const;
export const presetFile = fileURLToPath(new URL("../recordings/golive.json", import.meta.url));

export function loadPreset(path = presetFile): GoLivePreset {
  if (!existsSync(path)) return {};
  try {
    const p = JSON.parse(readFileSync(path, "utf8"));
    return {
      ...(typeof p.title === "string" && { title: p.title }),
      ...(typeof p.category?.id === "string" && typeof p.category?.name === "string" && { category: { id: p.category.id, name: p.category.name } }),
    };
  } catch {
    return {};
  }
}

export function savePreset(preset: GoLivePreset, path = presetFile) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ title: preset.title, category: preset.category }, null, 2) + "\n");
}

/**
 * Reads the user's answer to the category question:
 * "" keeps the current one, "-" is Other, a number picks from `results`, anything else is a new search.
 */
export function parseCategoryAnswer(
  answer: string | null | undefined,
  results: Category[],
): { keep: true } | { pick: { id: string; name: string } } | { search: string } {
  const a = (answer ?? "").trim();
  if (!a) return { keep: true };
  if (a === "-") return { pick: { ...OTHER } };
  const n = Number(a);
  if (Number.isInteger(n) && n >= 1 && n <= results.length) {
    const c = results[n - 1]!;
    return { pick: { id: c.game_mask_id, name: c.full_name } };
  }
  return { search: a };
}
