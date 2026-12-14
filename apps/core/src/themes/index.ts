// SPDX-License-Identifier: AGPL-3.0-only
// Installed themes and the active one (#41). Themes are data: validated, stored, never executed.
import { highContrast, neutral, neutralLight, type Theme } from "@hypedesk/theme-kit";
import type { Db } from "../db/index.ts";
import { themes as storedThemes } from "../db/themes.ts";

export const BUILTIN: Record<string, Theme> = {
  "builtin:neutral": neutral,
  "builtin:neutral-light": neutralLight,
  "builtin:high-contrast": highContrast,
};
const DEFAULT_ID = "builtin:neutral";

/** Every theme, official first, and the active one's id (a missing one falls back to Neutral). */
export async function listThemes(db: Db) {
  const store = storedThemes(db);
  const themes = [
    ...Object.entries(BUILTIN).map(([id, theme]) => ({ id, official: true, theme })),
    ...(await store.list()).map((t) => ({ ...t, official: false })),
  ];
  const stored = await store.active();
  const active = themes.some((t) => t.id === stored) ? (stored as string) : DEFAULT_ID;
  return { active, themes };
}

/** The active theme, for pages the core renders itself (the OBS overlays, #262). */
export const activeTheme = async (db: Db): Promise<Theme> => {
  const { active, themes } = await listThemes(db);
  return themes.find((t) => t.id === active)?.theme ?? neutral;
};
