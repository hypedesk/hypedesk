// SPDX-License-Identifier: AGPL-3.0-only
// Docking dashboard (BRIEF §5 "Layouts"): one dockview per context, locked outside edit mode.
import type { AnyWidgetDefinition } from "@hypedesk/widget-sdk";
import { resolveSettings } from "@hypedesk/widget-sdk";
import {
  type DockviewApi,
  type DockviewGroupDropLocation,
  DockviewReact,
  type IDockviewHeaderActionsProps,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import { createContext, useContext, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import "dockview-react/dist/styles/dockview.css";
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
}

// Panels and tabs render through dockview's portals; React context still reaches them.
const PropsContext = createContext<DashboardProps | null>(null);
const useShared = () => {
  const props = useContext(PropsContext);
  if (!props) throw new Error("Dashboard context missing");
  return props;
};

type InstanceSource = Pick<DashboardProps, "layout" | "registry" | "onLayoutChange">;

/** An instance's definition and props, or why it cannot render. */
function instanceProps({ layout, registry, onLayoutChange }: InstanceSource, id: string) {
  const instance = layout.widgets[id];
  const def = instance && registry.get(instance.widget);
  if (!instance || !def) return { error: "unknown" as const, widget: instance?.widget ?? id };
  let settings: unknown;
  try {
    settings = resolveSettings(def, instance.settings);
  } catch {
    return { error: "invalid" as const, def };
  }
  const setSettings = (patch: object) => {
    // Stored settings stay partial (only what differs from the defaults is kept as given).
    const stored = { ...instance.settings, ...patch };
    resolveSettings(def, stored);
    onLayoutChange({
      ...layout,
      widgets: { ...layout.widgets, [id]: { ...instance, settings: stored } },
    });
  };
  return { def, props: { instanceId: id, settings, setSettings } };
}

/** One instance's widget, without chrome: a dashboard panel, or a whole OBS source (#262). */
export function WidgetInstance({ id, ...source }: InstanceSource & { id: string }) {
  const r = instanceProps(source, id);
  const { t } = useTranslation();
  if (r.error === "unknown")
    return <div className="hd-panel-message">{t("unknownWidget", { id: r.widget })}</div>;
  if (r.error === "invalid")
    return <div className="hd-panel-message">{t("invalidSettings", { name: r.def.name })}</div>;
  const Widget = r.def.component;
  return <Widget {...r.props} />;
}

function WidgetPanel({ api }: IDockviewPanelProps) {
  return <WidgetInstance {...useShared()} id={api.id} />;
}

/** A panel's display name, in the UI language. */
function usePanelTitle(id: string) {
  const { layout, registry } = useShared();
  // Subscribes to language changes, so titles follow the UI language.
  useTranslation();
  const widgetId = layout.widgets[id]?.widget ?? "";
  return widgetName(widgetId, registry.get(widgetId)?.name);
}

/** Tab with the title only: buttons inside role=tab are nested-interactive (#340). */
function WidgetTab({ api }: IDockviewPanelHeaderProps) {
  const { editMode } = useShared();
  const title = usePanelTitle(api.id);
  return (
    // The tooltip shows the full name when a narrow group truncates the tab (#349).
    <div className="hd-tab" title={title}>
      {editMode && (
        <span className="hd-tab-grip" aria-hidden="true">
          ⋮⋮
        </span>
      )}
      <span className="hd-tab-title">{title}</span>
    </div>
  );
}

/** Group actions in edit mode: the active panel's settings and remove, then float or pop out the group. */
function GroupActions({ containerApi, group, activePanel }: IDockviewHeaderActionsProps) {
  const shared = useShared();
  const { t } = useTranslation();
  const active = activePanel && instanceProps(shared, activePanel.id);
  const Header = active && !active.error ? active.def.header : undefined;
  const title = usePanelTitle(activePanel?.id ?? "");
  const header = Header && active?.props && (
    <div className="hd-widget-header">
      <Header {...active.props} />
    </div>
  );
  if (!shared.editMode) return header ?? null;
  const floating = group.api.location.type === "floating";
  return (
    <div className="hd-group-actions">
      {header}
      {activePanel && shared.onOpenSettings && (
        <button
          type="button"
          className="hd-tab-action"
          aria-label={t("widgetSettings", { title })}
          title={t("widgetSettings", { title })}
          onClick={() => shared.onOpenSettings?.(activePanel.id)}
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
      {!floating && (
        <button
          type="button"
          className="hd-tab-action"
          title={t("float")}
          aria-label={t("float")}
          onClick={() => containerApi.addFloatingGroup(group)}
        >
          ⧉
        </button>
      )}
      <button
        type="button"
        className="hd-tab-action"
        title={t("popOut")}
        aria-label={t("popOut")}
        onClick={() => containerApi.addPopoutGroup(group)}
      >
        ↗
      </button>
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
  const api = useRef<DockviewApi | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const loading = useRef(false);
  // Each focus request applies once, so later layout changes don't steal the focus back.
  const focused = useRef<DashboardProps["focus"]>(undefined);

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
    <PropsContext.Provider value={props}>
      {/* The lock class sits outside dockview: floating windows mount next to its grid. */}
      <div
        ref={root}
        className={props.editMode ? "hd-dashboard" : "hd-dashboard hd-locked"}
        // dockview's tablist closes the tab on Delete/Backspace and ignores `locked` (#369).
        // Removing a widget goes only through the app's remove action (the × group action).
        // The key is re-sent from this element so window shortcuts (Delete = delete message)
        // still see it without passing through the tablist.
        onKeyDownCapture={(e) => {
          if (
            (e.key === "Delete" || e.key === "Backspace") &&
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
      </div>
    </PropsContext.Provider>
  );
}
