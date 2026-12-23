// SPDX-License-Identifier: AGPL-3.0-only
// Every key the core stores in `settings`, in one place so none is spelled twice or reused by accident.

export const ALERTS_KEY = "alerts.config";
export const STREAM_INFO_KEY = "streamInfo";
/** The widgets' own key → value store (`hd.store`). */
export const WIDGETS_STORE_KEY = "widgets.store";
/** Ids of the sources to start with the core. */
export const ENABLED_KEY = "sources.enabled";
/** Off-switch of the raw capture. Captures are on unless it is `false`. */
export const CAPTURE_KEY = "captures.enabled";
/** Session recording (#264). Off unless it is `true`. */
export const RECORD_KEY = "captures.session";
/** Global shortcuts (#232): action → combination. */
export const GLOBAL_SHORTCUTS_KEY = "shortcuts.global";
export const ACTIVE_LAYOUT_KEY = "layouts.active";
export const ACTIVE_THEME_KEY = "theme.active";
/** Connections → OBS (#180): the URL only; the password lives in the keychain. */
export const OBS_URL_KEY = "obs.url";
export const GOLIVE_KEYS = {
  enabled: "golive.enabled",
  preset: "golive.preset",
  session: "golive.session",
  lastTarget: "golive.lastTarget",
};
