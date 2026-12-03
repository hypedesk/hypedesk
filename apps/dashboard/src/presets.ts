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
              { size: 0.86, tabs: ["chat-1"] },
              { size: 0.14, tabs: ["send-1"] },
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
    dock: {
      root: {
        split: "column",
        children: [
          { size: 0.22, tabs: ["feed-1", "gifters-1"], active: "feed-1" },
          { size: 0.42, tabs: ["chat-1"] },
          { size: 0.1, tabs: ["send-1"] },
          { size: 0.14, tabs: ["user-1"] },
          { size: 0.12, tabs: ["connections-1"] },
        ],
      },
    },
  },
};
