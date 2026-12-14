// SPDX-License-Identifier: AGPL-3.0-only
// Keyboard moves (#381): which dockview call each menu item and Alt+Shift+arrow makes.
import { expect, test, vi } from "vitest";
import {
  reorderTarget,
  sideOfKey,
  splitPanel,
  splitTarget,
} from "../../../src/features/panel/panel-moves.ts";

interface FakeGroup {
  id: string;
  panels: FakePanel[];
  size: number;
}
interface FakePanel {
  id: string;
  group: FakeGroup;
  api: { moveTo: ReturnType<typeof vi.fn> };
}

function group(id: string, ids: string[]): FakeGroup {
  const g: FakeGroup = { id, panels: [], size: ids.length };
  g.panels = ids.map((p) => ({ id: p, group: g, api: { moveTo: vi.fn() } }));
  return g;
}
const containerApi = (neighbours: Partial<Record<string, FakeGroup>>) => ({
  adjacentGroupInDirection: vi.fn((_g: unknown, side: string) => neighbours[side]),
});

test("Alt+Shift+arrows map to sides; other combos map to nothing", () => {
  expect(sideOfKey("Alt+Shift+ArrowLeft")).toBe("left");
  expect(sideOfKey("Alt+Shift+ArrowRight")).toBe("right");
  expect(sideOfKey("Alt+Shift+ArrowUp")).toBe("up");
  expect(sideOfKey("Alt+Shift+ArrowDown")).toBe("down");
  expect(sideOfKey("Alt+ArrowLeft")).toBeUndefined();
  expect(sideOfKey("Shift+ArrowLeft")).toBeUndefined();
});

test("a panel that shares its group splits off beside its own group", () => {
  const g = group("g1", ["a", "b"]);
  const panel = g.panels[0] as FakePanel;
  const api = containerApi({});
  for (const [side, position] of [
    ["left", "left"],
    ["right", "right"],
    ["up", "top"],
    ["down", "bottom"],
  ] as const) {
    expect(splitTarget(api as never, panel as never, side)).toBe(g);
    expect(splitPanel(api as never, panel as never, side)).toBe(true);
    expect(panel.api.moveTo).toHaveBeenLastCalledWith({ group: g, position });
  }
  expect(api.adjacentGroupInDirection).not.toHaveBeenCalled();
});

test("a panel alone in its group moves past the neighbouring group on that side", () => {
  const g = group("g1", ["a"]);
  const left = group("g0", ["x"]);
  const panel = g.panels[0] as FakePanel;
  const api = containerApi({ left });
  expect(splitPanel(api as never, panel as never, "left")).toBe(true);
  expect(panel.api.moveTo).toHaveBeenCalledWith({ group: left, position: "left" });
});

test("a panel alone at the edge has nowhere to go: no call, false", () => {
  const g = group("g1", ["a"]);
  const panel = g.panels[0] as FakePanel;
  const api = containerApi({});
  expect(splitTarget(api as never, panel as never, "right")).toBeUndefined();
  expect(splitPanel(api as never, panel as never, "right")).toBe(false);
  expect(panel.api.moveTo).not.toHaveBeenCalled();
});

test("reordering a tab gives the index next to it, or nothing at either end", () => {
  const g = group("g1", ["a", "b", "c"]);
  const [a, b, c] = g.panels as [FakePanel, FakePanel, FakePanel];
  expect(reorderTarget(b as never, -1)).toBe(0);
  expect(reorderTarget(b as never, 1)).toBe(2);
  expect(reorderTarget(a as never, -1)).toBeUndefined();
  expect(reorderTarget(c as never, 1)).toBeUndefined();
});
