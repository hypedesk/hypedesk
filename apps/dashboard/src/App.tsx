// SPDX-License-Identifier: AGPL-3.0-only
import { createWidgetRegistry } from "@hypedesk/widget-sdk";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AddWidgetPanel } from "./AddWidgetPanel.tsx";
import { Dashboard } from "./Dashboard.tsx";
import { type Language, languages, setLanguage } from "./i18n.ts";
import { addInstance, type Layout, resolveContext } from "./layout.ts";
import { SettingsForm } from "./SettingsForm.tsx";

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

export function App({ widgets = registry }: { widgets?: typeof registry } = {}) {
  const [layout, setLayout] = useState(starter);
  const [editMode, setEditMode] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [context] = useState(() => resolveContext(location.search, innerWidth));
  const { t, i18n } = useTranslation();

  const sidePanel = () => {
    const instance = editing ? layout.widgets[editing] : undefined;
    const def = instance && widgets.get(instance.widget);
    if (editing && instance && def) {
      return (
        <SettingsForm
          key={editing}
          def={def}
          title={def.name}
          stored={instance.settings}
          onCancel={() => setEditing(null)}
          onSave={(settings) => {
            setLayout({
              ...layout,
              widgets: { ...layout.widgets, [editing]: { ...instance, settings } },
            });
            setEditing(null);
          }}
        />
      );
    }
    return (
      <AddWidgetPanel
        widgets={widgets.list()}
        onAdd={(widgetId) => setLayout(addInstance(layout, widgetId).layout)}
      />
    );
  };
  return (
    <div className="hd-app">
      <header className="hd-topbar">
        <button
          type="button"
          className="hd-button"
          aria-pressed={editMode}
          onClick={() => {
            setEditMode(!editMode);
            setEditing(null);
          }}
        >
          {editMode ? t("doneEditing") : t("editLayout")}
        </button>
        {/* ponytail: lives in the top bar until a settings screen exists. */}
        <label className="hd-field">
          {t("language")}
          <select
            className="hd-button"
            value={i18n.resolvedLanguage}
            onChange={(e) => setLanguage(e.target.value as Language)}
          >
            {Object.entries(languages).map(([code, name]) => (
              <option key={code} value={code} lang={code}>
                {name}
              </option>
            ))}
          </select>
        </label>
      </header>
      <main className="hd-main">
        <Dashboard
          layout={layout}
          context={context}
          registry={widgets}
          editMode={editMode}
          onLayoutChange={setLayout}
          onOpenSettings={setEditing}
        />
        {editMode && sidePanel()}
      </main>
    </div>
  );
}
