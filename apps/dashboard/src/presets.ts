// SPDX-License-Identifier: AGPL-3.0-only
// Default layout (#133), arranged as docs/mockups/claude-design/Main.png. Viewer metrics live in
// the top bar, so there is no metrics panel. Phase 2 panels of the mockup (goals, alert queue) are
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
    "connections-1": { widget: "core.connection-status", settings: {} },
  },
  contexts: {
    desktop: {
      root: {
        split: "row",
        children: [
          {
            size: 0.22,
            split: "column",
            children: [
              { size: 0.65, tabs: ["feed-1"] },
              { size: 0.35, tabs: ["gifters-1"] },
            ],
          },
          {
            size: 0.56,
            split: "column",
            children: [
              { size: 0.8, tabs: ["chat-1"] },
              { size: 0.2, tabs: ["send-1"] },
            ],
          },
          {
            size: 0.22,
            split: "column",
            children: [
              { size: 0.55, tabs: ["user-1"] },
              { size: 0.45, tabs: ["connections-1"] },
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
            tabs: ["feed-1", "gifters-1", "user-1", "connections-1"],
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
