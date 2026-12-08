// SPDX-License-Identifier: AGPL-3.0-only
import { createWidgetRegistry, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { AddWidgetPanel } from "./AddWidgetPanel.tsx";
import { Coachmarks } from "./Coachmarks.tsx";
import type { CoreHost } from "./core-host.ts";
import { Dashboard } from "./Dashboard.tsx";
import { type Language, languages, setLanguage, widgetName } from "./i18n.ts";
import { LayoutManager, LayoutSwitcher, useLayouts } from "./Layouts.tsx";
import { addInstance, type Layout, resolveContext } from "./layout.ts";
import { createLayoutStore, type LayoutStore, sortedLayouts } from "./layouts-store.ts";
import { ObsSettings } from "./ObsSettings.tsx";
import { Onboarding } from "./Onboarding.tsx";
import { gaming } from "./presets.ts";
import { SettingsForm } from "./SettingsForm.tsx";
import { StatusBar, TopBar } from "./Shell.tsx";
import { SourceSettings } from "./SourceSettings.tsx";
import { ThemeSettings } from "./ThemeSettings.tsx";
import { activeTheme, type ThemeController } from "./themes.ts";
import { UpdateBanner } from "./UpdateBanner.tsx";
import { readViewerMode, saveViewerMode, type ViewerMode } from "./viewer-metrics.ts";
import { activeViewersWidget } from "./widgets/active-viewers/index.tsx";
import { activityFeed } from "./widgets/activity-feed/index.tsx";
import { chat } from "./widgets/chat/index.ts";
import { clock } from "./widgets/clock/index.tsx";
import { connectionStatus } from "./widgets/connection-status/index.tsx";
import { goLive } from "./widgets/go-live/index.tsx";
import { quickNotes } from "./widgets/quick-notes/index.tsx";
import { sendMessage } from "./widgets/send-message/index.tsx";
import { topGifters } from "./widgets/top-gifters/index.tsx";
import { userCard } from "./widgets/user-card/index.tsx";
import { viewerMetrics } from "./widgets/viewer-metrics/index.tsx";

// Built-in widgets register here as they land (#42–#48); until then panels show a placeholder.
const registry = createWidgetRegistry();
registry.register(activityFeed);
registry.register(chat);
registry.register(sendMessage);
registry.register(topGifters);
registry.register(connectionStatus);
registry.register(viewerMetrics);
registry.register(goLive);
registry.register(userCard);
registry.register(activeViewersWidget);
registry.register(quickNotes);
registry.register(clock);

export interface AppProps {
  widgets?: typeof registry;
  host: CoreHost;
  /** Where the core listens, for the status bar. */
  coreAddress: string;
  themes: ThemeController;
  /** Named layouts (#40); without one, the Gaming preset in memory. */
  layouts?: LayoutStore;
}

export function App({ widgets = registry, host, coreAddress, themes, layouts }: AppProps) {
  const [store] = useState(() => layouts ?? createLayoutStore({ preset: gaming }));
  const state = useLayouts(store);
  const layout = state.layouts[state.active] ?? gaming;
  const setLayout = (next: Layout) => store.save(state.active, next);
  const [managing, setManaging] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [viewerMode, setViewerMode] = useState(readViewerMode);
  const [editing, setEditing] = useState<string | null>(null);
  const [context] = useState(() => resolveContext(location.search, innerWidth));
  // In the dock the catalog is an overlay opened on demand, so the layout keeps its width (#160).
  const dock = context === "dock";
  const [catalogOpen, setCatalogOpen] = useState(false);
  // The status bar opens the Connection status panel, or focuses the one already there (#200).
  const [focus, setFocus] = useState<{ id: string }>();
  const openConnections = () => {
    const widgetId = "core.connection-status";
    let id = Object.keys(layout.widgets).find((k) => layout.widgets[k]?.widget === widgetId);
    if (!id) {
      const added = addInstance(layout, widgetId);
      setLayout(added.layout);
      id = added.id;
    }
    setFocus({ id });
  };
  const { t, i18n } = useTranslation();
  const themeName = activeTheme(useSyncExternalStore(themes.subscribe, themes.get)).theme.name;
  // Onboarding (#49): the wizard on first launch (desktop only; a dock or phone is opened later),
  // then the tour over the real UI.
  const [onboarding, setOnboarding] = useState(false);
  const [tour, setTour] = useState(false);
  useEffect(() => {
    if (context !== "desktop") return;
    fetch(`${location.origin}/api/onboarding`)
      .then((res) => (res.ok ? res.json() : { done: true }))
      .then((s: { done: boolean }) => !s.done && setOnboarding(true))
      .catch(() => undefined);
  }, [context]);

  // Alt+1…9 switches to the n-th layout of the list (BRIEF §5).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = /^Digit([1-9])$/.exec(e.code)?.[1];
      if (!n || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = sortedLayouts(store.get())[Number(n) - 1];
      if (!target) return;
      e.preventDefault();
      store.activate(target.id);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [store]);

  const settingsPanel = (
    <aside className="hd-side-panel hd-settings-panel" aria-label={t("settings")}>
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
      <label className="hd-form-field">
        {t("viewerMode.title")}
        <select
          className="hd-input"
          value={viewerMode}
          onChange={(e) => {
            const mode = e.target.value as ViewerMode;
            setViewerMode(mode);
            saveViewerMode(mode);
          }}
        >
          <option value="platforms">{t("viewerMode.platforms")}</option>
          <option value="unified">{t("viewerMode.unified")}</option>
        </select>
      </label>
      <section aria-labelledby="hd-onb-rerun">
        <h3 id="hd-onb-rerun">{t("onboarding.title")}</h3>
        <p className="hd-muted">{t("onboarding.rerunHint")}</p>
        <button
          type="button"
          className="hd-button"
          onClick={() => {
            setSettingsOpen(false);
            setOnboarding(true);
          }}
        >
          {t("onboarding.rerun")}
        </button>
      </section>
      <SourceSettings />
      <ObsSettings />
      <ThemeSettings themes={themes} />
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
        onAdd={(widgetId) => {
          setLayout(addInstance(layout, widgetId).layout);
          setCatalogOpen(false);
        }}
        onClose={dock ? () => setCatalogOpen(false) : undefined}
      />
    );
  };
  if (managing)
    return (
      <WidgetHostProvider host={host}>
        <LayoutManager store={store} registry={widgets} onClose={() => setManaging(false)} />
      </WidgetHostProvider>
    );
  return (
    <WidgetHostProvider host={host}>
      <div className="hd-app" data-context={context}>
        <TopBar
          context={context}
          layoutSwitcher={
            <LayoutSwitcher
              store={store}
              compact={context !== "desktop"}
              onManage={() => setManaging(true)}
            />
          }
          editMode={editMode}
          onAddWidget={dock && editMode ? () => setCatalogOpen(true) : undefined}
          onToggleEdit={() => {
            setEditMode(!editMode);
            setCatalogOpen(false);
            setEditing(null);
            setSettingsOpen(false);
          }}
          settingsOpen={settingsOpen}
          viewerMode={viewerMode}
          onToggleSettings={() => {
            setSettingsOpen(!settingsOpen);
            setEditMode(false);
            setEditing(null);
          }}
        />
        {context === "desktop" && <UpdateBanner />}
        <main className="hd-main">
          {state.ready && (
            <Dashboard
              key={state.active}
              layout={layout}
              context={context}
              registry={widgets}
              editMode={editMode}
              onLayoutChange={setLayout}
              onOpenSettings={setEditing}
              focus={focus}
            />
          )}
          {editMode && (!dock || editing || catalogOpen) && sidePanel()}
          {settingsOpen && settingsPanel}
        </main>
        <StatusBar
          context={context}
          coreAddress={coreAddress}
          themeName={themeName}
          coreConnected={host.connected}
          saveMessage={state.saveMessage}
          onOpenConnections={openConnections}
        />
        {tour && (
          <Coachmarks
            steps={[
              { id: "layout" },
              { id: "edit" },
              {
                id: "add",
                target: "add-widget",
                enter: () => {
                  setEditMode(true);
                  setCatalogOpen(true);
                },
              },
              { id: "moderation" },
            ]}
            onClose={() => {
              setTour(false);
              setEditMode(false);
              setCatalogOpen(false);
            }}
          />
        )}
        {onboarding && (
          <Onboarding
            registry={widgets}
            themes={themes}
            onSkip={() => setOnboarding(false)}
            onFinish={(next) => {
              if (next) store.add(next, true);
              setOnboarding(false);
              setTour(true);
            }}
          />
        )}
      </div>
    </WidgetHostProvider>
  );
}
