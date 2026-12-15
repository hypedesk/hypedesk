// SPDX-License-Identifier: AGPL-3.0-only
import type {
  AddPanelPositionOptions,
  DockviewGroupDropLocation,
  DockviewGroupPanel,
  Position,
} from "dockview-react";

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

/** The drag data type of a catalog card (#380): its value is the widget id. */
export const WIDGET_MIME = "application/x-hypedesk-widget";

const DIRECTION = { left: "left", right: "right", top: "above", bottom: "below" } as const;

/**
 * Where a catalog card dropped at `position` opens (#380), as dockview's addPanel position: a side
 * of a group splits it, its middle or tab bar adds a tab (at `index` on the tab bar), and a side of
 * the layout's outer edge (no group) splits the whole layout. Undefined: dockview's default.
 */
export function dropPlacement(drop: {
  position: Position;
  group?: DockviewGroupPanel;
  index?: number;
}): AddPanelPositionOptions | undefined {
  const { position, group, index } = drop;
  if (position === "center") {
    if (!group) return undefined;
    return index === undefined ? { referenceGroup: group } : { referenceGroup: group, index };
  }
  const direction = DIRECTION[position];
  return group ? { referenceGroup: group, direction } : { direction };
}
