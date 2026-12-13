// SPDX-License-Identifier: AGPL-3.0-only
// HypeDesk layout JSON (BRIEF §5 "Layouts") ⇄ dockview's serialized form.
// Our format is the public one; dockview's `toJSON()` never leaves the dashboard.

import {
  type Box,
  CONTEXTS,
  type ContextLayout,
  type ContextName,
  type FloatingGroup,
  type Layout,
  type LayoutNode,
  type Split,
  type TabGroup,
} from "@hypedesk/widget-sdk/layout";
import {
  type GroupviewPanelState,
  Orientation,
  type SerializedDockview,
  type SerializedFloatingGroup,
  type SerializedGridObject,
} from "dockview-react";

/** dockview's serialized group (not re-exported by dockview-react). */
type GroupPanelViewState = NonNullable<SerializedFloatingGroup["data"]>;

export type {
  Box,
  ContextLayout,
  ContextName,
  FloatingGroup,
  Layout,
  LayoutNode,
  Split,
  TabGroup,
} from "@hypedesk/widget-sdk/layout";

/** What the converter needs from a widget definition. */
export type WidgetLookup = (
  widgetId: string,
) => { name: string; minSize?: { width: number; height: number } } | undefined;

/** A dock always carries `?view=dock`, so a narrow window without it is a phone. */
const MOBILE_MAX_WIDTH = 500;
/** Where a pop-out window comes back when the layout is reopened. */
const POPOUT_BOX: Box = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };

/** `?view=` wins; width is only a fallback (a dock and a phone are about as wide). */
export function resolveContext(search: string, width: number): ContextName {
  const view = new URLSearchParams(search).get("view");
  if ((CONTEXTS as readonly string[]).includes(view ?? "")) return view as ContextName;
  return width < MOBILE_MAX_WIDTH ? "mobile" : "desktop";
}

const isSplit = (n: LayoutNode): n is Split => "split" in n;

/** Every tab group of a tree, in reading order. */
const tabGroups = (n: LayoutNode): TabGroup[] =>
  isSplit(n)
    ? n.children.flatMap(tabGroups)
    : [n.active ? { tabs: n.tabs, active: n.active } : { tabs: n.tabs }];

/**
 * The arrangement for a context. A missing dock or mobile context is one column of the desktop
 * groups in order, floating ones last, like the Dock and Mobile presets (#350): desktop's
 * columns do not fit a narrow window.
 */
export function contextLayout(layout: Layout, ctx: ContextName): ContextLayout {
  const own = layout.contexts[ctx];
  if (own) return own;
  const { root, floating = [] } = layout.contexts.desktop;
  const groups = [...tabGroups(root), ...floating.flatMap(tabGroups)];
  // Explicit equal sizes, as fromDockview writes them, so an untouched fallback is not saved.
  const children = groups.map((g) => ({ ...g, size: round(1 / groups.length) }));
  return { root: { split: "column", children }, floating: [] };
}
const direction = (o: Orientation) => (o === Orientation.HORIZONTAL ? "row" : "column");
const orthogonal = (o: Orientation) =>
  o === Orientation.HORIZONTAL ? Orientation.VERTICAL : Orientation.HORIZONTAL;
const round = (n: number) => Math.round(n * 1e4) / 1e4;

/** Children with sizes normalised to fractions; same-direction child splits are inlined. */
function flatChildren(split: Split): { node: LayoutNode; share: number }[] {
  const total = split.children.reduce((sum, c) => sum + (c.size ?? 1), 0);
  return split.children.flatMap((c) => {
    const share = (c.size ?? 1) / total;
    if (isSplit(c) && c.split === split.split) {
      return flatChildren(c).map((g) => ({ node: g.node, share: g.share * share }));
    }
    return [{ node: c, share }];
  });
}

export function toDockview(
  layout: Layout,
  ctx: ContextName,
  size: { width: number; height: number },
  lookup: WidgetLookup,
): SerializedDockview {
  const { root, floating = [] } = contextLayout(layout, ctx);
  let groups = 0;
  const panels: Record<string, GroupviewPanelState> = {};

  const group = (g: { tabs: string[]; active?: string }): GroupPanelViewState => {
    for (const id of g.tabs) {
      const widgetId = layout.widgets[id]?.widget ?? id;
      const def = lookup(widgetId);
      panels[id] = {
        id,
        contentComponent: "widget",
        tabComponent: "widget",
        title: def?.name ?? widgetId,
        ...(def?.minSize && {
          minimumWidth: def.minSize.width,
          minimumHeight: def.minSize.height,
        }),
      };
    }
    groups += 1;
    return { id: String(groups), views: g.tabs, activeView: g.active ?? g.tabs[0] };
  };

  // `px` is this node's length along `o`, `cross` the other dimension.
  const node = (
    n: LayoutNode,
    o: Orientation,
    px: number,
    cross: number,
  ): SerializedGridObject<GroupPanelViewState> => {
    if (!isSplit(n)) return { type: "leaf", data: group(n), size: cross };
    return {
      type: "branch",
      size: cross,
      data: flatChildren(n).map((c) => node(c.node, orthogonal(o), cross, c.share * px)),
    };
  };

  // An empty root (every panel removed, #385) is a grid without groups: dockview's watermark.
  const rootSplit: Split = isSplit(root)
    ? root
    : { split: "row", children: root.tabs.length ? [root] : [] };
  const o = rootSplit.split === "row" ? Orientation.HORIZONTAL : Orientation.VERTICAL;
  const along = o === Orientation.HORIZONTAL ? size.width : size.height;
  const cross = o === Orientation.HORIZONTAL ? size.height : size.width;
  // Children of the root get lengths along `o`, hence the swapped arguments.
  const gridRoot = {
    type: "branch" as const,
    size: cross,
    data: flatChildren(rootSplit).map((c) => node(c.node, orthogonal(o), cross, c.share * along)),
  };

  const floatingGroups: SerializedFloatingGroup[] = floating.map((f) => ({
    data: group(f),
    position: {
      left: f.box.x * size.width,
      top: f.box.y * size.height,
      width: f.box.width * size.width,
      height: f.box.height * size.height,
    },
  }));

  return {
    grid: { root: gridRoot, orientation: o, width: size.width, height: size.height },
    panels,
    floatingGroups,
  };
}

export function fromDockview(s: SerializedDockview, layout: Layout, ctx: ContextName): Layout {
  const tabGroup = (d: GroupPanelViewState): TabGroup =>
    d.views.length > 1 && d.activeView
      ? { tabs: d.views, active: d.activeView }
      : { tabs: d.views };

  // `o` is the orientation this branch lays its children out in.
  // Groups without views (dockview keeps one in the grid while its panel is
  // popped out, #371) are dropped, and splits left with one child collapse.
  const node = (
    n: SerializedGridObject<GroupPanelViewState>,
    o: Orientation,
  ): LayoutNode | null => {
    if (n.type === "leaf") {
      const d = n.data as GroupPanelViewState;
      return d.views.length > 0 ? tabGroup(d) : null;
    }
    const kept = (n.data as SerializedGridObject<GroupPanelViewState>[])
      .map((c) => ({ size: c.size ?? 0, node: node(c, orthogonal(o)) }))
      .filter((c): c is { size: number; node: LayoutNode } => c.node !== null);
    if (kept.length === 0) return null;
    if (kept.length === 1 && kept[0]) return kept[0].node;
    const total = kept.reduce((sum, c) => sum + c.size, 0);
    return {
      split: direction(o),
      children: kept.map((c) => ({ ...c.node, size: round(c.size / total) })),
    };
  };

  // Guard against a hidden (0 px) dashboard.
  const width = s.grid.width || 1;
  const height = s.grid.height || 1;
  const leaves = (f: SerializedFloatingGroup): GroupPanelViewState[] => {
    if (f.data) return [f.data];
    const out: GroupPanelViewState[] = [];
    const walk = (n: SerializedGridObject<GroupPanelViewState>) => {
      if (n.type === "leaf") out.push(n.data as GroupPanelViewState);
      else for (const c of n.data as SerializedGridObject<GroupPanelViewState>[]) walk(c);
    };
    if (f.grid) walk(f.grid.root);
    return out;
  };
  const floating: FloatingGroup[] = [
    ...(s.floatingGroups ?? []).map((f) => {
      // ponytail: a floating window holding several groups is merged into one tab group.
      const views = leaves(f).flatMap((l) => l.views);
      const p = f.position as Record<string, number>;
      const left = p.left ?? width - (p.right ?? 0) - (p.width ?? 0);
      const top = p.top ?? height - (p.bottom ?? 0) - (p.height ?? 0);
      return {
        ...tabGroup({ id: "", views, activeView: leaves(f)[0]?.activeView }),
        box: {
          x: round(left / width),
          y: round(top / height),
          width: round((p.width ?? 0) / width),
          height: round((p.height ?? 0) / height),
        },
      };
    }),
    // Pop-out windows are not saved; they come back as floating groups (BRIEF §5).
    ...(s.popoutGroups ?? []).map((p) => ({
      ...tabGroup({ id: "", views: p.data?.views ?? [], activeView: p.data?.activeView }),
      box: POPOUT_BOX,
    })),
  ];

  // Every docked group empty: all popped out keeps the last saved tree; all removed is an empty
  // root, which shows the watermark (#385).
  const root = node(s.grid.root, s.grid.orientation) ??
    (s.popoutGroups?.length ? layout.contexts[ctx]?.root : undefined) ?? { tabs: [] };
  const ctxLayout: ContextLayout = { root: { ...root }, floating };
  // Drop the root's size: it is the whole dashboard.
  delete ctxLayout.root.size;
  const contexts = { ...layout.contexts, [ctx]: ctxLayout };

  const used = placedInstances(contexts);
  const widgets = Object.fromEntries(Object.entries(layout.widgets).filter(([id]) => used.has(id)));
  return { ...layout, widgets, contexts };
}

/** Instance ids that appear in any context's tree or floating groups. */
export function placedInstances(contexts: Layout["contexts"]): Set<string> {
  const used = new Set<string>();
  const collect = (n: LayoutNode) => {
    if (isSplit(n)) n.children.forEach(collect);
    else for (const t of n.tabs) used.add(t);
  };
  for (const c of Object.values(contexts)) {
    collect(c.root);
    for (const f of c.floating ?? []) for (const t of f.tabs) used.add(t);
  }
  return used;
}

/** Instances not placed in any context yet: just added from the catalog. */
export const unplacedInstances = (layout: Layout): string[] => {
  const placed = placedInstances(layout.contexts);
  return Object.keys(layout.widgets).filter((id) => !placed.has(id));
};

/** A new instance `<name>-<n>` of a widget, with empty settings (the defaults apply). */
export function addInstance(layout: Layout, widgetId: string): { layout: Layout; id: string } {
  const name = widgetId.slice(widgetId.indexOf(".") + 1);
  let n = 1;
  while (`${name}-${n}` in layout.widgets) n += 1;
  const id = `${name}-${n}`;
  return {
    id,
    layout: { ...layout, widgets: { ...layout.widgets, [id]: { widget: widgetId, settings: {} } } },
  };
}
