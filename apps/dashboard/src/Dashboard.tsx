// SPDX-License-Identifier: AGPL-3.0-only
// Docking dashboard (BRIEF §5 "Layouts"): one dockview per context, locked outside edit mode.
import type { AnyWidgetDefinition } from "@hypedesk/widget-sdk";
import { resolveSettings } from "@hypedesk/widget-sdk";
import {
  type DockviewApi,
  type DockviewGroupDropLocation,
  type DockviewGroupPanel,
  DockviewReact,
  type IDockviewHeaderActionsProps,
  type IDockviewPanel,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import {
  createContext,
  memo,
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import "dockview-react/dist/styles/dockview.css";
import { ActionsMenu } from "./ActionsMenu.tsx";
import "./dashboard.css";
import { i18n, widgetName } from "./i18n.ts";
import {
  type ContextName,
  contextLayout,
  fromDockview,
  type Layout,
  toDockview,
  unplacedInstances,
} from "./layout.ts";
import { reorderTarget, SIDES, type Side, splitPanel, splitTarget } from "./panel-moves.ts";
import { useChatStore } from "./widgets/chat/store.ts";

export interface DashboardProps {
  layout: Layout;
  context: ContextName;
  registry: { get(id: string): AnyWidgetDefinition | undefined };
  editMode: boolean;
  onLayoutChange(layout: Layout): void;
  /** Opens the settings form for one instance (#39). */
  onOpenSettings?(instanceId: string): void;
  /** An instance to open (if this context lacks it) and make active; a new object each request (#200). */
  focus?: { id: string };
  ref?: Ref<DashboardHandle>;
}

/** What App drives from outside: the Alt+Shift+arrow shortcut (#381). */
export interface DashboardHandle {
  /** Splits the active panel toward `side`, and announces the result. */
  splitActive(side: Side): void;
}

/** A keyboard move from the Move menu or a shortcut (#381). */
type Move =
  | { kind: "split"; side: Side }
  | { kind: "tab"; by: -1 | 1 }
  | { kind: "group"; group: DockviewGroupPanel }
  | { kind: "float" }
  | { kind: "window" };

/**
 * What panels, tabs and group actions share (#384). Its identity never changes, so a Dashboard
 * render does not re-render them: each one subscribes to the props it reads (`useShared`), and
 * re-renders only when that part changes.
 */
interface Shared {
  /** The latest props. */
  get(): DashboardProps;
  subscribe(listener: () => void): () => void;
  move(panel: IDockviewPanel, move: Move): void;
  /** Merges a patch into one instance's stored settings, and saves the layout. */
  setSettings(id: string, patch: object): void;
}
// Panels and tabs render through dockview's portals; React context still reaches them.
const SharedContext = createContext<Shared | null>(null);
const useDashboard = () => {
  const shared = useContext(SharedContext);
  if (!shared) throw new Error("Dashboard context missing");
  return shared;
};
/** One part of the latest props. `select` must return a value that stays equal while unchanged. */
function useShared<T>(select: (props: DashboardProps) => T): T {
  const shared = useDashboard();
  return useSyncExternalStore(shared.subscribe, () => select(shared.get()));
}

type InstanceSource = Pick<DashboardProps, "layout" | "registry" | "onLayoutChange">;

/** Merges a patch into an instance's stored settings; throws if the result is invalid. */
function patchSettings(
  { layout, registry, onLayoutChange }: InstanceSource,
  id: string,
  patch: object,
) {
  const instance = layout.widgets[id];
  const def = instance && registry.get(instance.widget);
  if (!instance || !def) return;
  // Stored settings stay partial (only what differs from the defaults is kept as given).
  const stored = { ...instance.settings, ...patch };
  resolveSettings(def, stored);
  onLayoutChange({
    ...layout,
    widgets: { ...layout.widgets, [id]: { ...instance, settings: stored } },
  });
}

type Instance = Layout["widgets"][string];

/**
 * An instance's definition and props, or why it cannot render. The result keeps its identity while
 * the instance, its definition and `update` do, so the widget does not re-render (#384).
 */
function useInstance(
  id: string,
  instance: Instance | undefined,
  registry: DashboardProps["registry"],
  update: (id: string, patch: object) => void,
) {
  const def = instance && registry.get(instance.widget);
  const setSettings = useCallback((patch: object) => update(id, patch), [id, update]);
  return useMemo(() => {
    if (!instance || !def) return { error: "unknown" as const, widget: instance?.widget ?? id };
    let settings: unknown;
    try {
      settings = resolveSettings(def, instance.settings);
    } catch {
      return { error: "invalid" as const, def };
    }
    return { def, props: { instanceId: id, settings, setSettings } };
  }, [id, instance, def, setSettings]);
}

/** Renders one instance; memoized by the instance's identity and a stable `update` (#384). */
const InstanceView = memo(function InstanceView({
  id,
  instance,
  registry,
  update,
}: {
  id: string;
  instance: Instance | undefined;
  registry: DashboardProps["registry"];
  update: (id: string, patch: object) => void;
}) {
  const r = useInstance(id, instance, registry, update);
  const { t } = useTranslation();
  if (r.error === "unknown")
    return <div className="hd-panel-message">{t("unknownWidget", { id: r.widget })}</div>;
  if (r.error === "invalid")
    return <div className="hd-panel-message">{t("invalidSettings", { name: r.def.name })}</div>;
  const Widget = r.def.component;
  return <Widget {...r.props} />;
});

/** One instance's widget, without chrome: a dashboard panel, or a whole OBS source (#262). */
export function WidgetInstance({ id, ...source }: InstanceSource & { id: string }) {
  // setSettings reads the latest layout when called, so its identity stays the same.
  const latest = useRef(source);
  latest.current = source;
  const update = useCallback(
    (i: string, patch: object) => patchSettings(latest.current, i, patch),
    [],
  );
  return (
    <InstanceView
      id={id}
      instance={source.layout.widgets[id]}
      registry={source.registry}
      update={update}
    />
  );
}

function WidgetPanel({ api }: IDockviewPanelProps) {
  const shared = useDashboard();
  const instance = useShared((p) => p.layout.widgets[api.id]);
  const registry = useShared((p) => p.registry);
  return (
    <InstanceView id={api.id} instance={instance} registry={registry} update={shared.setSettings} />
  );
}

/** A panel's display name, in the UI language. */
function panelTitle({ layout, registry }: Pick<DashboardProps, "layout" | "registry">, id: string) {
  const widgetId = layout.widgets[id]?.widget ?? "";
  return widgetName(widgetId, registry.get(widgetId)?.name);
}
function usePanelTitle(id: string) {
  // Subscribes to language changes, so titles follow the UI language.
  useTranslation();
  return useShared((p) => panelTitle(p, id));
}

/** A group's name in the Move menu: the titles of its tabs. */
const groupTitle = (
  props: Pick<DashboardProps, "layout" | "registry">,
  group: DockviewGroupPanel,
) => group.panels.map((p) => panelTitle(props, p.id)).join(", ");

/** Tab with the title only: buttons inside role=tab are nested-interactive (#340). */
function WidgetTab({ api }: IDockviewPanelHeaderProps) {
  const editMode = useShared((p) => p.editMode);
  const title = usePanelTitle(api.id);
  return (
    // The tooltip shows the full name when a narrow group truncates the tab (#349).
    <div className="hd-tab" title={title} data-panel={api.id}>
      {editMode && (
        <span className="hd-tab-grip" aria-hidden="true">
          ⋮⋮
        </span>
      )}
      <span className="hd-tab-title">{title}</span>
    </div>
  );
}

/**
 * The Move menu (#381): the keyboard alternative to dragging the active panel (WCAG 2.5.7). It lists
 * only moves that can happen from here.
 */
function MoveMenu({
  containerApi,
  group,
  panel,
  title,
}: {
  containerApi: DockviewApi;
  group: DockviewGroupPanel;
  panel: IDockviewPanel;
  title: string;
}) {
  const shared = useDashboard();
  const { t } = useTranslation();
  const others = containerApi.groups.filter((g) => g !== group);
  const location = group.api.location.type;
  return (
    <ActionsMenu
      id={`hd-move-${group.id}`}
      label={t("move.button", { title })}
      icon="✥"
      className="hd-move-menu"
      triggerClassName="hd-tab-action"
      fixed
    >
      {(close) => {
        const item = (key: string, label: string, move: Move) => (
          <button
            key={key}
            type="button"
            className="hd-menu-item"
            onClick={() => {
              close();
              shared.move(panel, move);
            }}
          >
            {label}
          </button>
        );
        return (
          <>
            {reorderTarget(panel, -1) !== undefined &&
              item("tab-left", t("move.tabLeft"), { kind: "tab", by: -1 })}
            {reorderTarget(panel, 1) !== undefined &&
              item("tab-right", t("move.tabRight"), { kind: "tab", by: 1 })}
            {SIDES.filter((side) => splitTarget(containerApi, panel, side)).map((side) =>
              item(`split-${side}`, t(`move.split.${side}`), { kind: "split", side }),
            )}
            {others.length > 0 && (
              <fieldset className="hd-move-groups">
                <legend>{t("move.toGroup")}</legend>
                {others.map((g) =>
                  item(`group-${g.id}`, groupTitle(shared.get(), g), { kind: "group", group: g }),
                )}
              </fieldset>
            )}
            {location !== "floating" && item("float", t("move.float"), { kind: "float" })}
            {location !== "popout" && item("window", t("move.window"), { kind: "window" })}
          </>
        );
      }}
    </ActionsMenu>
  );
}

/** Group actions in edit mode: the active panel's settings, remove and Move menu. */
function GroupActions({ containerApi, group, activePanel }: IDockviewHeaderActionsProps) {
  const shared = useDashboard();
  const { t } = useTranslation();
  const id = activePanel?.id ?? "";
  const editMode = useShared((p) => p.editMode);
  const canOpenSettings = useShared((p) => Boolean(p.onOpenSettings));
  const active = useInstance(
    id,
    useShared((p) => p.layout.widgets[id]),
    useShared((p) => p.registry),
    shared.setSettings,
  );
  const Header = activePanel && !active.error ? active.def.header : undefined;
  const title = usePanelTitle(id);
  const header = Header && active.props && (
    <div className="hd-widget-header">
      <Header {...active.props} />
    </div>
  );
  if (!editMode) return header ?? null;
  return (
    <div className="hd-group-actions">
      {header}
      {activePanel && canOpenSettings && (
        <button
          type="button"
          className="hd-tab-action"
          aria-label={t("widgetSettings", { title })}
          title={t("widgetSettings", { title })}
          onClick={() => shared.get().onOpenSettings?.(activePanel.id)}
        >
          ⚙
        </button>
      )}
      {activePanel && (
        <button
          type="button"
          className="hd-tab-action"
          aria-label={t("removeWidget", { title })}
          title={t("removeWidget", { title })}
          onClick={() => activePanel.api.close()}
        >
          ×
        </button>
      )}
      {activePanel && (
        <MoveMenu containerApi={containerApi} group={group} panel={activePanel} title={title} />
      )}
    </div>
  );
}

// Our CSS variables replace dockview's built-in themes; the gap separates panels as in the mockups.
// dndTabIndicator "line": dropping on a tab shows an insertion line, not a half-tab fill (#372).
const theme = {
  name: "hypedesk",
  className: "hd-dockview",
  colorScheme: "dark",
  gap: 6,
  dndTabIndicator: "line",
} as const;
/**
 * The label a drop overlay shows (#376), as an i18n key: a split side, or "add as tab" in the middle.
 * A drop on a tab has none: dndTabIndicator "line" draws a thin insertion line with no room for text.
 */
export function dropLabelKey(
  kind: DockviewGroupDropLocation,
  position: "top" | "bottom" | "left" | "right" | "center",
): string | null {
  return kind === "tab" ? null : `dropZone.${position}`;
}

const components = { widget: WidgetPanel };
const tabComponents = { widget: WidgetTab };

export function Dashboard(props: DashboardProps) {
  // dockview callbacks read the latest props from this ref.
  const shared = useRef({ props });
  shared.current.props = props;
  // The context panels read (#384): created once, and told after each commit that props may have
  // changed. Each subscriber re-renders only if the part it selects changed.
  const [context] = useState(() => {
    const listeners = new Set<() => void>();
    return {
      value: {
        get: () => shared.current.props,
        subscribe(listener: () => void) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        move: (panel: IDockviewPanel, m: Move) => moveRef.current(panel, m),
        setSettings: (id: string, patch: object) => patchSettings(shared.current.props, id, patch),
      } satisfies Shared,
      notify: () => {
        for (const listener of listeners) listener();
      },
    };
  });
  useLayoutEffect(context.notify);
  const api = useRef<DockviewApi | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const loading = useRef(false);
  // Each focus request applies once, so later layout changes don't steal the focus back.
  const focused = useRef<DashboardProps["focus"]>(undefined);
  const { t } = useTranslation();
  // Results of keyboard moves, for screen readers (#381).
  const [announcement, setAnnouncement] = useState("");

  /** Applies a keyboard move through dockview's API, so onChange saves it like a drag. */
  const move = (panel: IDockviewPanel, m: Move) => {
    const a = api.current;
    if (!a) return;
    const title = panelTitle(shared.current.props, panel.id);
    let done: string;
    if (m.kind === "split") {
      if (!splitPanel(a, panel, m.side)) {
        setAnnouncement(t(`move.none.${m.side}`, { title }));
        return;
      }
      done = t(`move.done.${m.side}`, { title });
    } else if (m.kind === "tab") {
      const index = reorderTarget(panel, m.by);
      if (index === undefined) return;
      panel.api.moveTo({ group: panel.group, index });
      done = t("move.done.tab", { title, n: index + 1, count: panel.group.size });
    } else if (m.kind === "group") {
      done = t("move.done.group", { title, titles: groupTitle(shared.current.props, m.group) });
      panel.api.moveTo({ group: m.group });
    } else if (m.kind === "float") {
      a.addFloatingGroup(panel);
      done = t("move.done.float", { title });
    } else {
      // The browser may block the new window; say so instead of failing silently.
      void a
        .addPopoutGroup(panel)
        .then((opened) =>
          setAnnouncement(t(opened ? "move.done.window" : "move.blocked", { title })),
        );
      return;
    }
    setAnnouncement(done);
    // The menu's trigger may have gone with the old group: keep the focus on the moved tab.
    requestAnimationFrame(() =>
      [...document.querySelectorAll<HTMLElement>(".hd-tab")]
        .find((tab) => tab.dataset.panel === panel.id)
        ?.closest<HTMLElement>(".dv-tab")
        ?.focus(),
    );
  };
  const moveRef = useRef(move);
  moveRef.current = move;
  useImperativeHandle(props.ref, () => ({
    splitActive(side) {
      const a = api.current;
      // The group holding the focus (a tab or a group action): a loaded layout has no active group
      // until the user clicks one.
      const focus = document.activeElement;
      const group = a?.groups.find((g) => focus && g.element.contains(focus)) ?? a?.activeGroup;
      const panel = group?.activePanel;
      if (panel) move(panel, { kind: "split", side });
    },
  }));

  const load = () => {
    const a = api.current;
    if (!a) return;
    const { layout, context, registry } = shared.current.props;
    loading.current = true;
    a.fromJSON(
      toDockview(
        layout,
        context,
        { width: a.width || window.innerWidth, height: a.height || window.innerHeight },
        (id) => {
          const def = registry.get(id);
          return { name: widgetName(id, def?.name), minSize: def?.minSize };
        },
      ),
    );
    // dockview reports the change on a microtask queued during fromJSON: let it pass as part of the
    // load, so a reload (undo, #374) is not saved back as a new edit.
    queueMicrotask(() => {
      loading.current = false;
    });
  };

  // Runs after onReady (child effects first). Switching context swaps the whole arrangement (each context keeps its own).
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload only when the context changes.
  useEffect(load, [props.context]);

  // A layout changed from outside (undo/redo, #374) reloads the arrangement. Our own saves come
  // back equal to what dockview shows, and a reload remounts every panel, so only a real
  // difference reloads.
  const shown = useRef(props.layout);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs per layout; load reads the latest props.
  useEffect(() => {
    const a = api.current;
    const { layout, context } = props;
    const before = JSON.stringify(contextLayout(shown.current, context));
    shown.current = layout;
    const next = JSON.stringify(contextLayout(layout, context));
    if (!a || before === next) return;
    if (JSON.stringify(fromDockview(a.toJSON(), layout, context).contexts[context]) !== next)
      load();
  }, [props.layout]);

  // Instances added from the catalog (#39) open as a tab in the active group; onChange then saves them.
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    const focus = props.focus !== focused.current ? props.focus : undefined;
    focused.current = props.focus;
    const ids = unplacedInstances(props.layout);
    if (focus) ids.push(focus.id);
    for (const id of ids) {
      if (a.getPanel(id)) continue;
      const widgetId = props.layout.widgets[id]?.widget ?? id;
      const def = props.registry.get(widgetId);
      a.addPanel({
        id,
        component: "widget",
        tabComponent: "widget",
        title: widgetName(widgetId, def?.name),
        ...(def?.minSize && {
          minimumWidth: def.minSize.width,
          minimumHeight: def.minSize.height,
        }),
      });
    }
    if (focus) a.getPanel(focus.id)?.api.setActive();
  }, [props.layout, props.registry, props.focus]);

  // Picking a chatter brings a hidden user card tab to the front (issue 352). Only a panel already in
  // this context: unlike `focus`, a pick never adds one.
  useEffect(
    () =>
      useChatStore.subscribe((s, prev) => {
        if (s.picks === prev.picks) return;
        const { widgets } = shared.current.props.layout;
        const card = api.current?.panels.find((p) => widgets[p.id]?.widget === "core.user-card");
        if (card && !card.api.isVisible) card.api.setActive();
      }),
    [],
  );

  const onChange = () => {
    const a = api.current;
    const { layout, context, editMode, onLayoutChange } = shared.current.props;
    // Locked: any change comes from the window (resize, minSize clamping), not the user.
    if (!a || loading.current || !editMode) return;
    const next = fromDockview(a.toJSON(), layout, context);
    // Ignore no-op events so a fallback context isn't saved needlessly.
    if (JSON.stringify(next.contexts[context]) === JSON.stringify(contextLayout(layout, context))) {
      return;
    }
    onLayoutChange(next);
  };

  return (
    <SharedContext.Provider value={context.value}>
      {/* The lock class sits outside dockview: floating windows mount next to its grid. */}
      <div
        ref={root}
        className={props.editMode ? "hd-dashboard" : "hd-dashboard hd-locked"}
        // dockview's tablist closes the tab on Delete/Backspace and ignores `locked` (#369).
        // Removing a widget goes only through the app's remove action (the × group action).
        // It also takes every arrow, modifiers or not, so Alt+Shift+arrows (move the panel, #381)
        // would only move the tab focus. These keys are re-sent from this element so window
        // shortcuts (Delete = delete message) still see them without passing through the tablist.
        onKeyDownCapture={(e) => {
          if (
            (e.key === "Delete" ||
              e.key === "Backspace" ||
              (e.altKey && e.shiftKey && e.key.startsWith("Arrow"))) &&
            e.target instanceof Element &&
            e.target.closest(".dv-tab")
          ) {
            e.stopPropagation();
            e.currentTarget.dispatchEvent(new KeyboardEvent("keydown", e.nativeEvent));
          }
        }}
      >
        <DockviewReact
          className="hd-dockview"
          theme={theme}
          components={components}
          tabComponents={tabComponents}
          rightHeaderActionsComponent={GroupActions}
          locked={!props.editMode}
          disableDnd={!props.editMode}
          onReady={(e) => {
            api.current = e.api;
            e.api.onDidLayoutChange(onChange);
            // dockview builds the overlay itself, so the label reaches its ::after through a
            // custom property (dashboard.css). No label: the property is removed and ::after is none.
            e.api.onWillShowOverlay((o) => {
              const key = dropLabelKey(o.kind, o.position);
              const style = root.current?.style;
              if (!key) style?.removeProperty("--hd-drop-label");
              else style?.setProperty("--hd-drop-label", JSON.stringify(i18n.t(key)));
            });
          }}
        />
        <p role="status" className="hd-visually-hidden">
          {announcement}
        </p>
      </div>
    </SharedContext.Provider>
  );
}
