// SPDX-License-Identifier: AGPL-3.0-only
import { createWidgetRegistry, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { AddWidgetPanel } from "./AddWidgetPanel.tsx";
import { AlertSettings } from "./AlertSettings.tsx";
import { BridgePack } from "./BridgePack.tsx";
import { Coachmarks } from "./Coachmarks.tsx";
import type { CoreHost } from "./core-host.ts";
import { Dashboard, type DashboardHandle } from "./Dashboard.tsx";
import { emptyHistory, record, redo, undo } from "./history.ts";
import { widgetName } from "./i18n.ts";
import { LanguageSelect } from "./LanguageSelect.tsx";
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
import { errorText } from "./messages.ts";
import { type Moderation, moderationBlock } from "./moderation.ts";
import { ObsBrowserSources, ObsSettings, WidgetObsUrls } from "./ObsSettings.tsx";
import { Onboarding } from "./Onboarding.tsx";
import { OverlayWidgets } from "./OverlayWidgets.tsx";
import { sideOfKey } from "./panel-moves.ts";
import { gaming } from "./presets.ts";
import { RecordSessionSettings } from "./RecordSession.tsx";
import { SettingsForm } from "./SettingsForm.tsx";
import { OpenSettingsContext, type SettingsGroup, SettingsView } from "./SettingsView.tsx";
import { EditBar, StatusBar, TopBar } from "./Shell.tsx";
import { ShortcutHelp } from "./ShortcutHelp.tsx";
import { ShutdownServer } from "./ShutdownServer.tsx";
import { SourceSettings } from "./SourceSettings.tsx";
import { StreamInfoSettings } from "./StreamInfoSettings.tsx";
import { comboOf, createShortcuts } from "./shortcuts.ts";
import { ThemeSettings } from "./ThemeSettings.tsx";
import { activeTheme, type ThemeController } from "./themes.ts";
import { UpdateBanner } from "./UpdateBanner.tsx";
import { readViewerMode, saveViewerMode, type ViewerMode } from "./viewer-metrics.ts";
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** The page a link asked for (#346); undefined opens the last one. */
  const [settingsPage, setSettingsPage] = useState<string>();
  const [viewerMode, setViewerMode] = useState(readViewerMode);
  const [editing, setEditing] = useState<string | null>(null);
  const compact = context !== "desktop";
  // The catalog opens on demand from the edit bar, so entering edit mode keeps the layout's size
  // (#375). In the dock and on a phone it is an overlay (#160, #378).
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
  const userCardId = Object.keys(layout.widgets).find(
    (k) => layout.widgets[k]?.widget === "core.user-card",
  );
  const { t } = useTranslation();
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

  const toggleEdit = () => {
    setEditMode(!editMode);
    setCatalogOpen(false);
    setEditing(null);
    setSettingsOpen(false);
  };
  const openCatalog = () => {
    setEditMode(true);
    setCatalogOpen(true);
    setEditing(null);
    setSettingsOpen(false);
  };
  const discard = () => {
    if (base) store.save(state.active, base);
    toggleEdit();
  };
  const toggleSettings = () => {
    setSettingsOpen(!settingsOpen);
    setSettingsPage(undefined);
    setEditMode(false);
    setEditing(null);
  };
  const openSettingsPage = (page: string) => {
    setSettingsOpen(true);
    setSettingsPage(page);
    setEditMode(false);
    setEditing(null);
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
    { id: "openSettings", keys: ["Ctrl+,"], run: toggleSettings },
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
        if (helpOpen) setHelpOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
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

  // Settings (#343): one page per option, grouped like the audit's tree.
  const settingsGroups: SettingsGroup[] = [
    {
      label: t("settingsNav.groups.general"),
      pages: [
        { id: "language", label: t("language"), render: () => <LanguageSelect /> },
        {
          id: "viewers",
          label: t("viewerMode.title"),
          render: () => (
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
          ),
        },
        {
          id: "setup",
          label: t("onboarding.title"),
          render: () => (
            <>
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
            </>
          ),
        },
      ],
    },
    {
      label: t("settingsNav.groups.connections"),
      pages: [
        { id: "sources", label: t("sourceSettings.title"), render: () => <SourceSettings /> },
        { id: "bridgePack", label: t("bridgePack.title"), render: () => <BridgePack /> },
      ],
    },
    {
      label: t("settingsNav.groups.obs"),
      pages: [
        { id: "obs", label: t("settingsNav.pages.obs"), render: () => <ObsSettings /> },
        {
          id: "browserSources",
          label: t("obsSettings.browser.title"),
          render: () => <ObsBrowserSources />,
        },
      ],
    },
    {
      label: t("settingsNav.groups.overlays"),
      pages: [
        {
          id: "overlayWidgets",
          label: t("overlayWidgets.title"),
          render: () => <OverlayWidgets />,
        },
        { id: "alerts", label: t("settingsNav.pages.alerts"), render: () => <AlertSettings /> },
      ],
    },
    {
      label: t("settingsNav.groups.stream"),
      pages: [
        { id: "streamInfo", label: t("streamInfo.title"), render: () => <StreamInfoSettings /> },
      ],
    },
    {
      label: t("settingsNav.groups.appearance"),
      pages: [
        {
          id: "theme",
          label: t("settingsNav.pages.theme"),
          render: () => <ThemeSettings themes={themes} />,
        },
      ],
    },
    {
      label: t("settingsNav.groups.advanced"),
      pages: [
        {
          id: "recordSession",
          label: t("recordSession.title"),
          render: () => <RecordSessionSettings />,
        },
        {
          id: "shortcuts",
          label: t("shortcuts.title"),
          render: () => (
            <>
              <p className="hd-muted">{t("settingsNav.shortcutsHint")}</p>
              <button type="button" className="hd-button" onClick={() => setHelpOpen(true)}>
                {t("settingsNav.showShortcuts")}
              </button>
            </>
          ),
        },
        { id: "server", label: t("shutdown.title"), render: () => <ShutdownServer /> },
      ],
    },
  ];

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
                  editMode={editMode}
                  onToggleEdit={toggleEdit}
                  settingsOpen={settingsOpen}
                  viewerMode={viewerMode}
                  onToggleSettings={toggleSettings}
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
            {context === "desktop" && <UpdateBanner />}
            <main className="hd-main" data-settings={settingsOpen || undefined}>
              {state.ready && (
                <OpenSettingsContext value={openSettingsPage}>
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
                </OpenSettingsContext>
              )}
              {editMode && (editing || catalogOpen) && sidePanel()}
              {settingsOpen && (
                <SettingsView
                  groups={settingsGroups}
                  compact={compact}
                  initialPage={settingsPage}
                  onClose={() => setSettingsOpen(false)}
                />
              )}
            </main>
            <StatusBar
              context={context}
              coreAddress={coreAddress}
              themeName={themeName}
              coreConnected={host.connected}
              saveMessage={state.saveMessage}
              onOpenConnections={openConnections}
            />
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
