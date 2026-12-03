// SPDX-License-Identifier: AGPL-3.0-only
// Theme state for the dashboard (#41): what the core has installed, which one is active, and the
// import being previewed. Applying a theme only ever writes CSS variables (theme-kit's `toCss`).
import { neutral, type Theme, toCss } from "@hypedesk/theme-kit";
import type { Store } from "@hypedesk/widget-sdk";

export interface ThemeEntry {
  id: string;
  official: boolean;
  theme: Theme;
}

export interface ThemeState {
  active: string;
  themes: readonly ThemeEntry[];
  /** A validated import shown live but not saved yet. */
  preview: Theme | null;
}

export interface ThemeController extends Store<ThemeState> {
  load(): Promise<void>;
  preview(theme: Theme | null): void;
  /** Saves the theme in the core and makes it the active one. */
  install(theme: Theme): Promise<void>;
  activate(id: string): Promise<void>;
  /** Asks the core to download a theme; resolves to its raw text. Rejects with an error code. */
  fetchUrl(url: string): Promise<string>;
}

export const activeTheme = (s: ThemeState): ThemeEntry =>
  s.themes.find((t) => t.id === s.active) ?? {
    id: "builtin:neutral",
    official: true,
    theme: neutral,
  };

export class ThemeRequestError extends Error {
  constructor(
    readonly code: string,
    readonly detail: { status?: number; errors?: string[] } = {},
  ) {
    super(code);
  }
}

export interface ThemeControllerOptions {
  base: string;
  fetch?: typeof fetch;
  /** Where the CSS variables go; main.tsx passes a <style> element. */
  apply(css: string): void;
}

export function createThemes({ base, fetch: http = fetch, apply }: ThemeControllerOptions) {
  let state: ThemeState = { active: "builtin:neutral", themes: [], preview: null };
  const listeners = new Set<() => void>();
  const set = (next: Partial<ThemeState>) => {
    state = { ...state, ...next };
    apply(toCss(state.preview ?? activeTheme(state).theme));
    for (const cb of listeners) cb();
  };

  const call = async (path: string, method = "GET", body?: unknown) => {
    const res = await http(`${base}/api/themes${path}`, {
      method,
      ...(body !== undefined && {
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    });
    const data = res.status === 204 ? undefined : await res.json().catch(() => ({}));
    if (!res.ok) throw new ThemeRequestError(data?.error ?? "http_status", data ?? {});
    return data;
  };

  const load = async () => {
    const { active, themes } = await call("");
    set({ active, themes });
  };

  const controller: ThemeController = {
    get: () => state,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    load,
    preview: (preview) => set({ preview }),
    async install(theme) {
      const { id } = await call("", "POST", theme);
      await call("/active", "PUT", { id });
      state = { ...state, preview: null };
      await load();
    },
    async activate(id) {
      await call("/active", "PUT", { id });
      await load();
    },
    async fetchUrl(url) {
      return (await call("/fetch", "POST", { url })).text;
    },
  };
  apply(toCss(neutral)); // Until the core answers.
  return controller;
}
