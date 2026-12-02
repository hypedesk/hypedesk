// SPDX-License-Identifier: AGPL-3.0-only
import { createWidgetRegistry } from "@hypedesk/widget-sdk";
import { useState } from "react";
import { Dashboard } from "./Dashboard.tsx";
import { type Layout, resolveContext } from "./layout.ts";
import { strings } from "./strings.ts";

// Built-in widgets register here as they land (#42–#48); until then panels show a placeholder.
const registry = createWidgetRegistry();

// ponytail: in-memory starter layout; named layouts and persistence come with #40 and #24.
const starter: Layout = {
  name: "Default",
  widgets: {
    "chat-1": { widget: "core.chat", settings: {} },
    "feed-1": { widget: "core.activity-feed", settings: {} },
    "metrics-1": { widget: "core.viewer-metrics", settings: {} },
  },
  contexts: {
    desktop: {
      root: {
        split: "row",
        children: [
          { size: 0.25, tabs: ["metrics-1"] },
          { size: 0.5, tabs: ["chat-1"] },
          { size: 0.25, tabs: ["feed-1"] },
        ],
      },
    },
    dock: {
      root: {
        split: "column",
        children: [
          { size: 0.15, tabs: ["metrics-1"] },
          { size: 0.85, tabs: ["chat-1", "feed-1"], active: "chat-1" },
        ],
      },
    },
  },
};

export function App() {
  const [layout, setLayout] = useState(starter);
  const [editMode, setEditMode] = useState(false);
  const [context] = useState(() => resolveContext(location.search, innerWidth));
  return (
    <div className="hd-app">
      <header className="hd-topbar">
        <button
          type="button"
          className="hd-button"
          aria-pressed={editMode}
          onClick={() => setEditMode(!editMode)}
        >
          {editMode ? strings.doneEditing : strings.editLayout}
        </button>
      </header>
      <main className="hd-main">
        <Dashboard
          layout={layout}
          context={context}
          registry={registry}
          editMode={editMode}
          onLayoutChange={setLayout}
        />
      </main>
    </div>
  );
}
