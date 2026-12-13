// SPDX-License-Identifier: AGPL-3.0-only
// Default layout (#133), arranged as docs/mockups/claude-design/Main.png. Viewer metrics live in
// the top bar and connections in the status bar (which opens their panel), so no preset has those
// panels (#200). Phase 2 panels of the mockup (goals, alert queue) are
// left out until their widgets exist.
import type { Layout } from "@hypedesk/widget-sdk/layout";

export const gaming: Layout = {
  name: "Gaming",
  widgets: {
    "feed-1": { widget: "core.activity-feed", settings: {} },
    "gifters-1": { widget: "core.top-gifters", settings: {} },
    "chat-1": { widget: "core.chat", settings: {} },
    "send-1": { widget: "core.send-message", settings: {} },
    "user-1": { widget: "core.user-card", settings: {} },
  },
  contexts: {
    desktop: {
      root: {
        split: "row",
        children: [
          // The user card is a tab beside Top gifters (issue 352): picking a chatter brings it to the
          // front, so it needs no fixed column of its own.
          {
            size: 0.26,
            split: "column",
            children: [
              { size: 0.55, tabs: ["feed-1"] },
              { size: 0.45, tabs: ["gifters-1", "user-1"], active: "gifters-1" },
            ],
          },
          {
            size: 0.74,
            split: "column",
            children: [
              { size: 0.8, tabs: ["chat-1"] },
              { size: 0.2, tabs: ["send-1"] },
            ],
          },
        ],
      },
    },
    // Fits a 400 × 600 dock (#160): three groups, the rest as tabs, so the minimum heights fit
    // with room left to resize.
    dock: {
      root: {
        split: "column",
        children: [
          {
            size: 0.3,
            tabs: ["feed-1", "gifters-1", "user-1"],
            active: "feed-1",
          },
          { size: 0.48, tabs: ["chat-1"] },
          { size: 0.22, tabs: ["send-1"] },
        ],
      },
    },
  },
};

// Onboarding starting points (#49, BRIEF §5). Phase 2 widgets of the mockup (alert queue) are left
// out until they exist. Dock and Mobile are one column in every context, so they need only `desktop`.
const column = (...groups: [number, string[]][]) => ({
  split: "column" as const,
  children: groups.map(([size, tabs]) => ({ size, tabs })),
});

export const moderator: Layout = {
  name: "Moderator",
  widgets: {
    "chat-1": { widget: "core.chat", settings: {} },
    "send-1": { widget: "core.send-message", settings: {} },
    "user-1": { widget: "core.user-card", settings: {} },
    "feed-1": { widget: "core.activity-feed", settings: {} },
  },
  contexts: {
    desktop: {
      root: {
        split: "row",
        children: [
          { size: 0.62, ...column([0.82, ["chat-1"]], [0.18, ["send-1"]]) },
          { size: 0.38, ...column([0.5, ["user-1"]], [0.5, ["feed-1"]]) },
        ],
      },
    },
  },
};

export const compactDock: Layout = {
  name: "Compact OBS dock",
  widgets: {
    "feed-1": { widget: "core.activity-feed", settings: {} },
    "chat-1": { widget: "core.chat", settings: {} },
    "send-1": { widget: "core.send-message", settings: {} },
  },
  contexts: { desktop: { root: column([0.3, ["feed-1"]], [0.5, ["chat-1"]], [0.2, ["send-1"]]) } },
};

export const mobile: Layout = {
  name: "Mobile",
  widgets: {
    "chat-1": { widget: "core.chat", settings: {} },
    "feed-1": { widget: "core.activity-feed", settings: {} },
    "send-1": { widget: "core.send-message", settings: {} },
  },
  contexts: { desktop: { root: column([0.82, ["chat-1", "feed-1"]], [0.18, ["send-1"]]) } },
};

/**
 * The presets a stored layout can come from, by the id prefix it is stored under (#383): the
 * first-run layout is stored as `gaming`, and onboarding stores its layout as `<preset>-<new id>`.
 * Copies and imports get a plain new id, which starts with a timestamp, so they name no preset.
 */
export const PRESETS = { gaming, moderator, dock: compactDock, mobile } as const;
export type PresetId = keyof typeof PRESETS;

/** The preset a layout was created from, if any. */
export const presetOf = (layoutId: string): Layout | undefined => {
  const prefix = layoutId.split("-")[0] ?? "";
  return Object.hasOwn(PRESETS, prefix) ? PRESETS[prefix as PresetId] : undefined;
};

/**
 * "Reset to preset" (#383): the preset's contexts and instances, keeping the name and the settings
 * of every instance that is still the same widget. Instances the preset does not place go.
 */
export const resetToPreset = (layout: Layout, preset: Layout): Layout => ({
  ...layout,
  widgets: Object.fromEntries(
    Object.entries(preset.widgets).map(([id, w]) => {
      const kept = layout.widgets[id];
      return [id, kept?.widget === w.widget ? kept : w];
    }),
  ),
  contexts: preset.contexts,
});
