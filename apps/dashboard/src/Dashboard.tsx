// SPDX-License-Identifier: AGPL-3.0-only
// Docking dashboard (BRIEF §5 "Layouts"): one dockview per context, locked outside edit mode.
import type { AnyWidgetDefinition } from "@hypedesk/widget-sdk";
import { resolveSettings } from "@hypedesk/widget-sdk";
import {
  type DockviewApi,
  DockviewReact,
  type IDockviewHeaderActionsProps,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import { createContext, useContext, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import "dockview-react/dist/styles/dockview.css";
import "./dashboard.css";
import { widgetName } from "./i18n.ts";
import {
  type ContextName,
  contextLayout,
  fromDockview,
  type Layout,
  toDockview,
  unplacedInstances,
} from "./layout.ts";

export interface DashboardProps {
  layout: Layout;
  context: ContextName;
  registry: { get(id: string): AnyWidgetDefinition | undefined };
  editMode: boolean;
  onLayoutChange(layout: Layout): void;
  /** Opens the settings form for one instance (#39). */
  onOpenSettings?(instanceId: string): void;
}

// Panels and tabs render through dockview's portals; React context still reaches them.
const PropsContext = createContext<DashboardProps | null>(null);
const useShared = () => {
  const props = useContext(PropsContext);
  if (!props) throw new Error("Dashboard context missing");
  return props;
};

function WidgetPanel({ api }: IDockviewPanelProps) {
  const { layout, registry } = useShared();
  const { t } = useTranslation();
  const instance = layout.widgets[api.id];
  const def = instance && registry.get(instance.widget);
  if (!instance || !def) {
    return (
      <div className="hd-panel-message">
        {t("unknownWidget", { id: instance?.widget ?? api.id })}
      </div>
    );
  }
  let settings: unknown;
  try {
    settings = resolveSettings(def, instance.settings);
  } catch {
    return <div className="hd-panel-message">{t("invalidSettings", { name: def.name })}</div>;
  }
  const Widget = def.component;
  return <Widget instanceId={api.id} settings={settings} />;
}

/** Tab without a close button; settings and remove appear only in edit mode. */
function WidgetTab({ api }: IDockviewPanelHeaderProps) {
  const { editMode, onOpenSettings, layout, registry } = useShared();
  // Subscribes to language changes, so titles follow the UI language.
  const { t } = useTranslation();
  const widgetId = layout.widgets[api.id]?.widget ?? "";
  const title = widgetName(widgetId, registry.get(widgetId)?.name);
  return (
    <div className="hd-tab">
      <span className="hd-tab-title">{title}</span>
      {editMode && (
        <>
          {onOpenSettings && (
            <button
              type="button"
              className="hd-tab-action"
              aria-label={t("widgetSettings", { title })}
              title={t("widgetSettings", { title })}
              onClick={(e) => {
                e.stopPropagation();
                onOpenSettings(api.id);
              }}
            >
              ⚙
            </button>
          )}
          <button
            type="button"
            className="hd-tab-action"
            aria-label={t("removeWidget", { title })}
            title={t("removeWidget", { title })}
            onClick={(e) => {
              e.stopPropagation();
              api.close();
            }}
          >
            ×
          </button>
        </>
      )}
    </div>
  );
}

/** Group actions in edit mode: float the group, or pop it out to its own window. */
function GroupActions({ containerApi, group }: IDockviewHeaderActionsProps) {
  const { editMode } = useShared();
  const { t } = useTranslation();
  if (!editMode) return null;
  const floating = group.api.location.type === "floating";
  return (
    <div className="hd-group-actions">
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
const theme = { name: "hypedesk", className: "hd-dockview", colorScheme: "dark", gap: 6 } as const;
const components = { widget: WidgetPanel };
const tabComponents = { widget: WidgetTab };

export function Dashboard(props: DashboardProps) {
  // dockview callbacks read the latest props from this ref.
  const shared = useRef({ props });
  shared.current.props = props;
  const api = useRef<DockviewApi | null>(null);
  const loading = useRef(false);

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
    loading.current = false;
  };

  // Runs after onReady (child effects first). Switching context swaps the whole arrangement (each context keeps its own).
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload only when the context changes.
  useEffect(load, [props.context]);

  // Instances added from the catalog (#39) open as a tab in the active group; onChange then saves them.
  useEffect(() => {
    const a = api.current;
    if (!a) return;
    for (const id of unplacedInstances(props.layout)) {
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
  }, [props.layout, props.registry]);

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
      <div className={props.editMode ? "hd-dashboard" : "hd-dashboard hd-locked"}>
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
          }}
        />
      </div>
    </PropsContext.Provider>
  );
}
