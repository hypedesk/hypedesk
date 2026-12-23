// SPDX-License-Identifier: AGPL-3.0-only
// Keeps this window up to date with the other clients (#517): the desktop app, the OBS dock and a
// phone share the core's layouts and theme.
import type { LayoutStore } from "../features/panel/layouts/store.ts";
import type { CoreHost } from "../lib/core-host.ts";
import type { ThemeController } from "../lib/themes.ts";

/** Reads what another client changed, and everything after each (re)connection. */
export function followCore(host: CoreHost, layouts: LayoutStore, themes: ThemeController) {
  // Background: the theme stays as it is, and the next connection reads it again.
  const loadThemes = () => void themes.load().catch(() => {});
  // Frames sent while the socket was down are lost.
  const catchUp = () => {
    if (!host.connected.get()) return;
    layouts.reload();
    loadThemes();
  };
  catchUp();
  const offConnected = host.connected.subscribe(catchUp);
  const offChanged = host.onChanged((change) =>
    change.what === "theme" ? loadThemes() : layouts.reload(change.id),
  );
  return () => {
    offConnected();
    offChanged();
  };
}
