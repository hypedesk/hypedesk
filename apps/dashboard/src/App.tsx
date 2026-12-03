// SPDX-License-Identifier: AGPL-3.0-only
import { createWidgetRegistry, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AddWidgetPanel } from "./AddWidgetPanel.tsx";
import type { CoreHost } from "./core-host.ts";
import { Dashboard } from "./Dashboard.tsx";
import { type Language, languages, setLanguage, widgetName } from "./i18n.ts";
import { addInstance, resolveContext } from "./layout.ts";
import { gaming } from "./presets.ts";
import { SettingsForm } from "./SettingsForm.tsx";
import { StatusBar, TopBar } from "./Shell.tsx";

// Built-in widgets register here as they land (#42–#48); until then panels show a placeholder.
const registry = createWidgetRegistry();

export interface AppProps {
  widgets?: typeof registry;
  host: CoreHost;
  /** Where the core listens, for the status bar. */
  coreAddress: string;
  themeName: string;
}

export function App({ widgets = registry, host, coreAddress, themeName }: AppProps) {
  // ponytail: in-memory layout; named layouts and persistence come with #40 and #24.
  const [layout, setLayout] = useState(gaming);
  const [editMode, setEditMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [context] = useState(() => resolveContext(location.search, innerWidth));
  const { t, i18n } = useTranslation();

  const settingsPanel = (
    <aside className="hd-side-panel" aria-label={t("settings")}>
      <h2>{t("settings")}</h2>
      <label className="hd-form-field">
        {t("language")}
        <select
          className="hd-input"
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
    </aside>
  );

  const sidePanel = () => {
    const instance = editing ? layout.widgets[editing] : undefined;
    const def = instance && widgets.get(instance.widget);
    if (editing && instance && def) {
      return (
        <SettingsForm
          key={editing}
          def={def}
          title={widgetName(def.id, def.name)}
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
    <WidgetHostProvider host={host}>
      <div className="hd-app" data-context={context}>
        <TopBar
          context={context}
          layoutName={layout.name}
          editMode={editMode}
          onToggleEdit={() => {
            setEditMode(!editMode);
            setEditing(null);
            setSettingsOpen(false);
          }}
          settingsOpen={settingsOpen}
          onToggleSettings={() => {
            setSettingsOpen(!settingsOpen);
            setEditMode(false);
            setEditing(null);
          }}
        />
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
          {settingsOpen && settingsPanel}
        </main>
        <StatusBar
          context={context}
          coreAddress={coreAddress}
          themeName={themeName}
          coreConnected={host.connected}
        />
      </div>
    </WidgetHostProvider>
  );
}
