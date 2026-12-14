// SPDX-License-Identifier: AGPL-3.0-only
// Onboarding wizard logic (#49, BRIEF §5): starting points, the widget checklist applied to a
// preset, and the platforms → startup sources mapping (#161).
import { addInstance, type Layout, type LayoutNode } from "../../features/panel/layouts/layout.ts";
import { PRESETS, type PresetId } from "../../features/panel/layouts/presets.ts";

export type StartingPointId = "streamer" | "moderator" | "dock" | "mobile" | "blank";

/** Blank has no layout: the schema needs at least one widget, so the Widgets step asks for one. */
export const STARTING_POINTS: { id: StartingPointId; preset?: PresetId; layout: Layout | null }[] =
  [
    { id: "streamer", preset: "gaming", layout: PRESETS.gaming },
    { id: "moderator", preset: "moderator", layout: PRESETS.moderator },
    { id: "dock", preset: "dock", layout: PRESETS.dock },
    { id: "mobile", preset: "mobile", layout: PRESETS.mobile },
    { id: "blank", layout: null },
  ];

/** Distinct widget ids of a layout, in instance order. */
export const widgetsOf = (layout: Layout | null) => [
  ...new Set(Object.values(layout?.widgets ?? {}).map((w) => w.widget)),
];

/** A node without the instances not in `keep`; empty groups and splits go, one-child splits collapse. */
function prune(node: LayoutNode, keep: Set<string>): LayoutNode | null {
  if ("tabs" in node) {
    const tabs = node.tabs.filter((t) => keep.has(t));
    if (!tabs.length) return null;
    const { active, ...rest } = node;
    return { ...rest, tabs, ...(active && tabs.includes(active) && { active }) };
  }
  const children = node.children.flatMap((c) => prune(c, keep) ?? []);
  if (children.length === 0) return null;
  if (children.length === 1) {
    const { size: _, ...only } = children[0] as LayoutNode;
    return node.size === undefined ? only : { ...only, size: node.size };
  }
  return { ...node, children };
}

/**
 * The preset with only the checked widgets: unchecked instances leave every context, checked
 * widgets the preset lacks get a group of their own on desktop. `null` when nothing is checked.
 */
export function pickWidgets(base: Layout | null, widgetIds: string[]): Layout | null {
  const wanted = new Set(widgetIds);
  let layout: Layout = {
    name: base?.name ?? "Blank",
    widgets: Object.fromEntries(
      Object.entries(base?.widgets ?? {}).filter(([, w]) => wanted.has(w.widget)),
    ),
    contexts: { desktop: { root: { tabs: [] } } },
  };
  const keep = new Set(Object.keys(layout.widgets));
  const contexts: Layout["contexts"] = { ...layout.contexts };
  for (const [name, ctx] of Object.entries(base?.contexts ?? {})) {
    const root = prune(ctx.root, keep);
    const floating = ctx.floating?.flatMap((f) => {
      const g = prune(f, keep);
      return g && "tabs" in g ? [{ ...g, box: f.box }] : [];
    });
    if (root)
      contexts[name as keyof Layout["contexts"]] = { root, ...(floating?.length && { floating }) };
  }
  const present = new Set(widgetsOf(layout));
  const added: string[] = [];
  for (const widgetId of widgetIds) {
    if (present.has(widgetId)) continue;
    const next = addInstance(layout, widgetId);
    layout = next.layout;
    added.push(next.id);
  }
  if (!Object.keys(layout.widgets).length) return null;
  if (added.length) {
    const root = contexts.desktop.root;
    const groups: LayoutNode[] = [
      ...("tabs" in root
        ? root.tabs.length
          ? [root]
          : []
        : root.split === "row"
          ? root.children
          : [root]),
      ...added.map((id) => ({ tabs: [id] })),
    ];
    // Added groups share the row evenly with what is there; the user arranges it next.
    const size = Math.round(1e4 / groups.length) / 1e4;
    contexts.desktop = {
      ...contexts.desktop,
      root:
        groups.length === 1
          ? { tabs: [added[0] as string] }
          : { split: "row", children: groups.map((g) => ({ ...g, size })) },
    };
  }
  return { ...layout, contexts };
}

export type StreamPlatform = "twitch" | "kick" | "tiktok" | "youtube";

/** The source each platform reads through in Phase 1 (BRIEF §4: Kick via Streamer.bot). */
export const PLATFORM_SOURCES: Record<StreamPlatform, string> = {
  twitch: "twitch:streamerbot",
  kick: "kick:streamerbot",
  youtube: "youtube:streamerbot",
  tiktok: "tiktok:tikfinity",
};
const PLATFORM_SOURCE_IDS = new Set(Object.values(PLATFORM_SOURCES));

/** Startup selection for the picked platforms; sources that are not a platform (donations) stay. */
export const startupSelection = (
  enabled: string[],
  available: string[],
  platforms: StreamPlatform[],
) => [
  ...enabled.filter((id) => !PLATFORM_SOURCE_IDS.has(id)),
  ...platforms.map((p) => PLATFORM_SOURCES[p]).filter((id) => available.includes(id)),
];

/** Platforms whose source is enabled: the Platforms step starts from the current selection. */
export const platformsOf = (enabled: string[]) =>
  (Object.keys(PLATFORM_SOURCES) as StreamPlatform[]).filter((p) =>
    enabled.includes(PLATFORM_SOURCES[p]),
  );
