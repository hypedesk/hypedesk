// SPDX-License-Identifier: AGPL-3.0-only
import { createWidgetRegistry, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { AddWidgetPanel } from "./AddWidgetPanel.tsx";
import { useAwayEvents } from "./activity-badge.ts";
import { Coachmarks } from "./Coachmarks.tsx";
import { Dashboard, type DashboardHandle } from "./Dashboard.tsx";
import { WidgetObsUrls } from "./features/connections/ObsSettings.tsx";
import { UpdateBanner } from "./features/updates/UpdateBanner.tsx";
import { useUpdateAvailable } from "./features/updates/UpdatesPage.tsx";
import { emptyHistory, record, redo, undo } from "./history.ts";
import { LayoutManager, LayoutSwitcher, useLayouts } from "./Layouts.tsx";
import {
  addInstance,
  contextLayout,
  type Layout,
  placedInstances,
  resolveContext,
  unplacedInstances,
} from "./layout.ts";
import { createLayoutStore, type LayoutStore, sortedLayouts } from "./layouts-store.ts";
import type { CoreHost } from "./lib/core-host.ts";
import { widgetName } from "./lib/i18n.ts";
import { errorText } from "./lib/messages.ts";
import { type Moderation, moderationBlock } from "./lib/moderation.ts";
import {
  hrefOf,
  NavigateContext,
  navigate,
  type Route,
  resolveRoute,
  SECTION_IDS,
  type SectionId,
  usePathname,
} from "./lib/routes.ts";
import { activeTheme, type ThemeController } from "./lib/themes.ts";
import { readViewerMode, saveViewerMode } from "./lib/viewer-metrics.ts";
import { Onboarding } from "./Onboarding.tsx";
import { sideOfKey } from "./panel-moves.ts";
import { gaming } from "./presets.ts";
import { Rail } from "./Rail.tsx";
import { SectionView } from "./SectionView.tsx";
import { SettingsForm } from "./SettingsForm.tsx";
import { EditBar, StatusBar, TopBar } from "./Shell.tsx";
import { ShortcutHelp } from "./ShortcutHelp.tsx";
import { appSections } from "./sections.tsx";
import { comboOf, createShortcuts } from "./shortcuts.ts";
import { activeViewersWidget } from "./widgets/active-viewers/index.tsx";
import { activityFeed } from "./widgets/activity-feed/index.tsx";
import { AlertsContext, alertQueue } from "./widgets/alert-queue/index.tsx";
import { chat } from "./widgets/chat/index.ts";
import { useChatStore } from "./widgets/chat/store.ts";
import { clock } from "./widgets/clock/index.tsx";
import { connectionStatus } from "./widgets/connection-status/index.tsx";
import { goLive } from "./widgets/go-live/index.tsx";
import { GoalsContext, goals } from "./widgets/goals/index.tsx";
import { quickNotes } from "./widgets/quick-notes/index.tsx";
import { sendMessage } from "./widgets/send-message/index.tsx";
import { topGifters } from "./widgets/top-gifters/index.tsx";
import { userCard } from "./widgets/user-card/index.tsx";
import { viewerMetrics } from "./widgets/viewer-metrics/index.tsx";

/** What the timeout shortcut gives, in seconds. */
const SHORTCUT_TIMEOUT = 600;
/** How long a shortcut's notice stays, in ms. */
const NOTICE_MS = 5000;
/** How long the "Removed X · Undo" and "Added X · Undo" toasts stay, in ms (#374, #379): long
 * enough to reach their button. */
const UNDO_TOAST_MS = 10000;

// Built-in widgets register here as they land (#42–#48); until then panels show a placeholder.
export const registry = createWidgetRegistry();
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
registry.register(alertQueue);
registry.register(goals);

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
  const [managing, setManaging] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const dashboard = useRef<DashboardHandle>(null);
  const [context] = useState(() => resolveContext(location.search, innerWidth));
  // Undo/redo (#374): snapshots of the layout during one edit session of one layout.
  const [history, setHistory] = useState(emptyHistory<Layout>);
  /** The widget the last change added or removed, for the "Added/Removed X · Undo" toast. */
  const [toast, setToast] = useState<{ kind: "added" | "removed"; name: string }>();
  /** The layout when the edit session started, which Discard restores (#375). */
  const [base, setBase] = useState<Layout>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new session per edit mode and layout.
  useEffect(() => {
    setHistory(emptyHistory());
    setToast(undefined);
    setBase(editMode ? layout : undefined);
  }, [editMode, state.active]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), UNDO_TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  const nameOf = (widgetId: string) => widgetName(widgetId, widgets.get(widgetId)?.name);
  const setLayout = (next: Layout) => {
    // An instance just added from the catalog is unplaced until dockview opens it: that second
    // save completes the same step, so it records nothing and keeps the "Added" toast.
    if (editMode && unplacedInstances(layout).length === 0) {
      setHistory((h) => record(h, layout));
      // The instances this context shows (the key only names the slot placedInstances reads).
      const shown = (l: Layout) => placedInstances({ desktop: contextLayout(l, context) });
      const after = shown(next);
      const gone = [...shown(layout)].find((id) => !after.has(id));
      const widgetId = gone && layout.widgets[gone]?.widget;
      setToast(widgetId ? { kind: "removed", name: nameOf(widgetId) } : undefined);
    }
    store.save(state.active, next);
  };
  const step = (move: typeof undo) => {
    const r = move(history, layout);
    if (!r) return;
    setHistory(r.history);
    setToast(undefined);
    store.save(state.active, r.value);
  };
  const [viewerMode, setViewerMode] = useState(readViewerMode);
  // Before the rail, Settings remembered its page (#343), which may now live in another section:
  // the URL says the page now (#438), so the old key is dropped (#442).
  useEffect(() => {
    try {
      localStorage.removeItem("hypedesk.settingsPage");
    } catch {
      // Storage blocked: there is nothing stored to drop.
    }
  }, []);
  // Sections (BRIEF §6 v26, #438): the URL says which one is shown.
  const pathname = usePathname();
  const go = (route: Route) => navigate(route);
  const [editing, setEditing] = useState<string | null>(null);
  const compact = context !== "desktop";
  // The catalog opens on demand from the edit bar, so entering edit mode keeps the layout's size
  // (#375). In the dock and on a phone it is an overlay (#160, #378).
  const [catalogOpen, setCatalogOpen] = useState(false);
  // The status bar opens the Connection status panel, or focuses the one already there (#200).
  const [focus, setFocus] = useState<{ id: string }>();
  const openConnections = () => {
    if (!go({ section: "panel" })) return;
    const widgetId = "core.connection-status";
    let id = Object.keys(layout.widgets).find((k) => layout.widgets[k]?.widget === widgetId);
    if (!id) {
      const added = addInstance(layout, widgetId);
      setLayout(added.layout);
      id = added.id;
    }
    setFocus({ id });
  };
  const userCardId = Object.keys(layout.widgets).find(
    (k) => layout.widgets[k]?.widget === "core.user-card",
  );
  const { t } = useTranslation();
  const sections = appSections({
    t,
    themes,
    viewerMode,
    setViewerMode: (mode) => {
      setViewerMode(mode);
      saveViewerMode(mode);
    },
    openShortcutHelp: () => setHelpOpen(true),
    rerunSetup: () => {
      if (!go({ section: "panel" })) return;
      setOnboarding(true);
    },
  });
  const pageIds = Object.fromEntries(
    sections.map((s) => [s.id, s.groups.flatMap((g) => g.pages.map((p) => p.id))]),
  ) as Record<SectionId, string[]>;
  const route = resolveRoute(pathname, pageIds);
  const canonical = hrefOf(route, "");
  // Unknown paths and pages are replaced by what is shown, so Back never returns to them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `route` is derived from `canonical`.
  useEffect(() => {
    if (canonical !== pathname) navigate(route, { replace: true });
  }, [canonical, pathname]);
  const onPanel = route.section === "panel";
  const awayEvents = useAwayEvents(host.onEvent, !onPanel);
  const section = sections.find((s) => s.id === route.section);
  const updateAvailable = useUpdateAvailable();
  // The Updates page shows the banner itself (#452).
  const onUpdates = route.section === "settings" && route.page === "about";
  // Leaving Panel ends edit mode (Done: the changes are already saved) and closes the catalog.
  useEffect(() => {
    if (onPanel) return;
    setEditMode(false);
    setCatalogOpen(false);
    setEditing(null);
  }, [onPanel]);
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

  // Leaving a section can be refused (the overlay editor's unsaved changes, #440).
  const toggleEdit = () => {
    if (!go({ section: "panel" })) return;
    setEditMode(!editMode);
    setCatalogOpen(false);
    setEditing(null);
  };
  const openCatalog = () => {
    if (!go({ section: "panel" })) return;
    setEditMode(true);
    setCatalogOpen(true);
    setEditing(null);
  };
  const discard = () => {
    if (base) store.save(state.active, base);
    toggleEdit();
  };

  // Keyboard shortcuts (#68). A shortcut that can't act says why in `notice`.
  const [helpOpen, setHelpOpen] = useState(false);
  const [notice, setNotice] = useState<string>();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(undefined), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  // The message a first Shift+B armed: a ban takes the combo twice.
  const armedBan = useRef<string>(undefined);
  const moderate = (cap: Moderation) => {
    const m = useChatStore.getState().selectedMessage;
    if (!m) return setNotice(t("shortcuts.noMessage"));
    const why = moderationBlock(t, host.sources.get(), m.platform, cap);
    if (why)
      return setNotice(
        t("shortcuts.disabled", { action: t(`user-card.actions.${cap}`), reason: why }),
      );
    const name = m.user.displayName;
    if (cap === "ban" && armedBan.current !== m.id) {
      armedBan.current = m.id;
      return setNotice(t("shortcuts.confirmBan", { name }));
    }
    armedBan.current = undefined;
    const target = { platform: m.platform, userId: m.user.id };
    const done =
      cap === "deleteMessage"
        ? host.actions.deleteMessage(m.id)
        : cap === "timeout"
          ? host.actions.timeout({ ...target, seconds: SHORTCUT_TIMEOUT })
          : host.actions.ban(target);
    done.then(
      () => setNotice(t(`shortcuts.done.${cap}`, { name })),
      (e) => setNotice(errorText(t, e)),
    );
  };
  const shortcuts = createShortcuts([
    {
      // Alt+1…9 switches to the n-th layout of the list (BRIEF §5).
      id: "switchLayout",
      keys: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Alt+${n}`),
      label: "Alt+1…9",
      run: (combo) => {
        const target = sortedLayouts(store.get())[Number(combo.slice(-1)) - 1];
        if (!target) return false;
        store.activate(target.id);
      },
    },
    { id: "toggleEdit", keys: ["E"], run: toggleEdit },
    {
      // Splits the active panel toward the arrow, without dragging (#381, WCAG 2.5.7).
      id: "movePanel",
      keys: ["Left", "Right", "Up", "Down"].map((k) => `Alt+Shift+Arrow${k}`),
      label: "Alt+Shift+←↑→↓",
      run: (combo) => {
        const side = sideOfKey(combo);
        if (!editMode || !side || !dashboard.current) return false;
        dashboard.current.splitActive(side);
      },
    },
    { id: "openCatalog", keys: ["A"], run: openCatalog },
    {
      // The sections in rail order (BRIEF §6 v26).
      id: "openSection",
      keys: SECTION_IDS.map((_, i) => `Ctrl+${i + 1}`),
      label: "Ctrl+1…5",
      run: (combo) => go({ section: SECTION_IDS[Number(combo.slice(-1)) - 1] as SectionId }),
    },
    { id: "openSettings", keys: ["Ctrl+,"], run: () => go({ section: "settings" }) },
    // Edit mode only: elsewhere Ctrl+Z stays with the browser (#374).
    {
      id: "undo",
      keys: ["Ctrl+Z", "Meta+Z"],
      label: "Ctrl/⌘+Z",
      run: () => (editMode ? step(undo) : false),
    },
    {
      id: "redo",
      keys: ["Ctrl+Shift+Z", "Shift+Meta+Z"],
      label: "Ctrl/⌘+Shift+Z",
      run: () => (editMode ? step(redo) : false),
    },
    {
      id: "focusMessageBox",
      keys: ["/"],
      run: () => {
        const box = document.querySelector<HTMLInputElement>(".hd-send-row input");
        if (box) box.focus();
        else setNotice(t("shortcuts.noMessageBox"));
      },
    },
    { id: "deleteMessage", keys: ["Delete"], run: () => moderate("deleteMessage") },
    { id: "timeout", keys: ["T"], run: () => moderate("timeout") },
    { id: "ban", keys: ["Shift+B"], run: () => moderate("ban") },
    { id: "help", keys: ["?", "Ctrl+/"], run: () => setHelpOpen(!helpOpen) },
    {
      id: "close",
      keys: ["Escape"],
      run: () => {
        const field = document.activeElement;
        // A section is a place, not a dialog: Escape does not leave it (BRIEF §6 v26).
        if (helpOpen) setHelpOpen(false);
        else if (field instanceof HTMLElement && field.matches("input, textarea, select"))
          field.blur();
        // Escape = Done (#375): the changes are already saved, it only closes the mode.
        else if (editMode) toggleEdit();
        else return false;
      },
    },
  ]);
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    // The layout manager, the wizard and the tour take the whole window or their own keys.
    if (managing || onboarding || tour) return;
    if (comboOf(e) !== "Shift+B") armedBan.current = undefined;
    shortcuts.handle(e);
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    addEventListener("keydown", listener);
    return () => removeEventListener("keydown", listener);
  }, []);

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
        >
          <WidgetObsUrls instanceId={editing} />
        </SettingsForm>
      );
    }
    return (
      <AddWidgetPanel
        widgets={widgets.list()}
        onAdd={(widgetId) => {
          setLayout(addInstance(layout, widgetId).layout);
          setToast({ kind: "added", name: nameOf(widgetId) });
          setCatalogOpen(false);
        }}
        onClose={() => setCatalogOpen(false)}
      />
    );
  };
  if (managing)
    return (
      <WidgetHostProvider host={host}>
        <AlertsContext value={host.alerts}>
          <GoalsContext value={host.goals}>
            <LayoutManager store={store} registry={widgets} onClose={() => setManaging(false)} />
          </GoalsContext>
        </AlertsContext>
      </WidgetHostProvider>
    );
  return (
    <WidgetHostProvider host={host}>
      <AlertsContext value={host.alerts}>
        <GoalsContext value={host.goals}>
          <div className="hd-app" data-context={context}>
            {/* The edit bar covers the top bar, so the grid keeps its size (#375). */}
            <div className="hd-topbar-slot">
              <div inert={editMode} aria-hidden={editMode || undefined}>
                <TopBar
                  context={context}
                  layoutSwitcher={
                    <LayoutSwitcher
                      store={store}
                      compact={compact}
                      onManage={() => setManaging(true)}
                    />
                  }
                  panel={onPanel}
                  editMode={editMode}
                  onToggleEdit={toggleEdit}
                  viewerMode={viewerMode}
                />
              </div>
              {editMode && (
                <EditBar
                  onAddWidget={() => {
                    setCatalogOpen(true);
                    setEditing(null);
                  }}
                  onUndo={() => step(undo)}
                  canUndo={history.past.length > 0}
                  onDiscard={discard}
                  canDiscard={!!base && base !== layout}
                  onDone={toggleEdit}
                />
              )}
            </div>
            {context === "desktop" && !onUpdates && <UpdateBanner />}
            <div className="hd-body">
              {!compact && (
                <Rail
                  sections={sections}
                  current={route.section}
                  onNavigate={go}
                  awayEvents={awayEvents}
                  updateAvailable={updateAvailable}
                />
              )}
              <main className="hd-main">
                {/* Panel stays mounted while another section shows, so the stream never stops. */}
                <div className="hd-panel" hidden={!onPanel} inert={!onPanel}>
                  {state.ready && (
                    <NavigateContext value={go}>
                      <Dashboard
                        ref={dashboard}
                        key={state.active}
                        layout={layout}
                        context={context}
                        registry={widgets}
                        editMode={editMode}
                        onLayoutChange={setLayout}
                        onOpenSettings={setEditing}
                        onAddWidget={() => {
                          openCatalog();
                          // From the empty-layout watermark (#385): the keyboard lands in the catalog.
                          requestAnimationFrame(() =>
                            document
                              .querySelector<HTMLElement>('[data-coachmark="add-widget"] input')
                              ?.focus(),
                          );
                        }}
                        focus={focus}
                      />
                    </NavigateContext>
                  )}
                  {editMode && (editing || catalogOpen) && sidePanel()}
                </div>
                {!onPanel && section && (
                  <SectionView
                    key={section.id}
                    section={section.id}
                    label={section.label}
                    groups={section.groups}
                    page={route.page}
                    compact={compact}
                    onNavigate={go}
                  />
                )}
              </main>
            </div>
            <StatusBar
              context={context}
              coreAddress={coreAddress}
              themeName={themeName}
              coreConnected={host.connected}
              saveMessage={state.saveMessage}
              onOpenConnections={openConnections}
            />
            {/* Dock and phone: the rail is a bottom icon bar, below the status bar (#439). */}
            {compact && (
              <Rail
                sections={sections}
                current={route.section}
                onNavigate={go}
                awayEvents={awayEvents}
                updateAvailable={updateAvailable}
                bottom
              />
            )}
            <div role="status" className="hd-shortcut-notice">
              {toast ? (
                <span className="hd-undo-toast">
                  {t(`layoutHistory.${toast.kind}`, { name: toast.name })}
                  <button type="button" className="hd-button" onClick={() => step(undo)}>
                    {t("layoutHistory.undo")}
                  </button>
                </span>
              ) : (
                notice
              )}
            </div>
            {helpOpen && (
              <ShortcutHelp shortcuts={shortcuts.list} onClose={() => setHelpOpen(false)} />
            )}
            {tour && (
              <Coachmarks
                steps={[
                  { id: "rail" },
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
                  {
                    id: "moderation",
                    // The user card can be a background tab (issue 352): bring it to the front.
                    ...(userCardId && { enter: () => setFocus({ id: userCardId }) }),
                  },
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
                onFinish={(next, preset) => {
                  if (next) store.add(next, true, preset);
                  setOnboarding(false);
                  setTour(true);
                }}
              />
            )}
          </div>
        </GoalsContext>
      </AlertsContext>
    </WidgetHostProvider>
  );
}
