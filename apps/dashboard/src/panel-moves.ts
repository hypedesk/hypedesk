// SPDX-License-Identifier: AGPL-3.0-only
// Keyboard alternatives to dragging a panel (#381, WCAG 2.5.7). Every move goes through dockview's
// free API (`panel.api.moveTo`), so it fires onDidLayoutChange like a drag: saved and undoable (#374).
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel, Position } from "dockview-react";

export type Side = "left" | "right" | "up" | "down";
export const SIDES: readonly Side[] = ["left", "right", "up", "down"];

const POSITION: Record<Side, Position> = {
  left: "left",
  right: "right",
  up: "top",
  down: "bottom",
};
const KEY: Record<string, Side> = {
  "Alt+Shift+ArrowLeft": "left",
  "Alt+Shift+ArrowRight": "right",
  "Alt+Shift+ArrowUp": "up",
  "Alt+Shift+ArrowDown": "down",
};

/** The side an Alt+Shift+arrow combo (as `comboOf` writes it) points to. */
export const sideOfKey = (combo: string): Side | undefined => KEY[combo];

type Neighbours = Pick<DockviewApi, "adjacentGroupInDirection">;

/**
 * The group a split toward `side` lands next to. A panel that shares its group splits off beside
 * that group; one alone in its group moves past the neighbouring group on that side (as dropping it
 * on that group's edge would), and has nowhere to go at the edge of the grid.
 */
export function splitTarget(api: Neighbours, panel: IDockviewPanel, side: Side) {
  if (panel.group.size > 1) return panel.group;
  // The interface dockview returns is its group class at runtime, which moveTo takes.
  return api.adjacentGroupInDirection(panel.group, side) as DockviewGroupPanel | undefined;
}

/** Splits `panel` toward `side`; false when it has nowhere to go. */
export function splitPanel(api: Neighbours, panel: IDockviewPanel, side: Side): boolean {
  const group = splitTarget(api, panel, side);
  if (!group) return false;
  panel.api.moveTo({ group, position: POSITION[side] });
  return true;
}

/** The tab index one step `by` away within the panel's group, or undefined at either end. */
export function reorderTarget(panel: IDockviewPanel, by: -1 | 1): number | undefined {
  const index = panel.group.panels.indexOf(panel) + by;
  return index >= 0 && index < panel.group.size ? index : undefined;
}
