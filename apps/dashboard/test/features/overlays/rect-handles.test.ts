// SPDX-License-Identifier: AGPL-3.0-only
// The overlay editor's handles (#413): moving, resizing and nudging a `rect` in percent of the
// canvas, inside the viewport, with `resize`, `lockAspect`, `min`, Shift and snapping.
import type { Field } from "@hypedesk/overlay-runtime";
import { expect, test } from "vitest";
import {
  handlesFor,
  moveRect,
  nudgeRect,
  resizeRect,
} from "../../../src/features/overlays/rect-math.ts";

type RectField = Extract<Field, { type: "rect" }>;
const field = (over: Partial<RectField> = {}): RectField => ({
  type: "rect",
  label: "Box",
  value: { x: 10, y: 10, width: 40, height: 20 },
  ...over,
});
const box = { x: 10, y: 10, width: 40, height: 20 };

test("handlesFor: all eight, corners only with lockAspect, one axis for resize width/height, none", () => {
  expect(handlesFor(field())).toEqual(["nw", "n", "ne", "e", "se", "s", "sw", "w"]);
  expect(handlesFor(field({ lockAspect: true }))).toEqual(["nw", "ne", "se", "sw"]);
  expect(handlesFor(field({ resize: "width" }))).toEqual(["e", "w"]);
  expect(handlesFor(field({ resize: "height", lockAspect: true }))).toEqual(["n", "s"]);
  expect(handlesFor(field({ resize: "none" }))).toEqual([]);
});

test("moveRect: moves by the delta and stays inside the viewport, keeping the anchor", () => {
  expect(moveRect({ ...box, anchor: "center" }, 5, -3)).toEqual({
    x: 15,
    y: 7,
    width: 40,
    height: 20,
    anchor: "center",
  });
  expect(moveRect(box, 80, 95)).toEqual({ x: 60, y: 80, width: 40, height: 20 });
  expect(moveRect(box, -50, -50)).toEqual({ x: 0, y: 0, width: 40, height: 20 });
  // Pointer deltas are rounded to 0.01 %.
  expect(moveRect(box, 1.23456, 0)).toEqual({ x: 11.23, y: 10, width: 40, height: 20 });
});

test("moveRect: snaps an edge or the center to the canvas edges and center within the tolerance", () => {
  const snap = { x: 1, y: 1 };
  // Left edge near 0.
  expect(moveRect(box, -9.5, 0, snap).x).toBe(0);
  // Center (x + 20) near 50.
  expect(moveRect(box, 20.6, 0, snap).x).toBe(30);
  // Right edge (x + 40) near 100.
  expect(moveRect(box, 49.3, 0, snap).x).toBe(60);
  // Bottom edge near 100.
  expect(moveRect(box, 0, 69.2, snap).y).toBe(80);
  // Out of tolerance: no snap.
  expect(moveRect(box, 18, 0, snap).x).toBe(28);
  // Without a tolerance nothing snaps.
  expect(moveRect(box, -9.5, 0).x).toBe(0.5);
});

test("resizeRect: each handle moves its edges; the opposite edges stay", () => {
  const f = field();
  expect(resizeRect(box, "e", 10, 99, f)).toEqual({ x: 10, y: 10, width: 50, height: 20 });
  expect(resizeRect(box, "w", 5, 0, f)).toEqual({ x: 15, y: 10, width: 35, height: 20 });
  expect(resizeRect(box, "s", 0, 5, f)).toEqual({ x: 10, y: 10, width: 40, height: 25 });
  expect(resizeRect(box, "n", 0, -5, f)).toEqual({ x: 10, y: 5, width: 40, height: 25 });
  expect(resizeRect(box, "se", 10, 10, f)).toEqual({ x: 10, y: 10, width: 50, height: 30 });
  expect(resizeRect(box, "nw", -10, -5, f)).toEqual({ x: 0, y: 5, width: 50, height: 25 });
});

test("resizeRect: stays inside the viewport and respects min (at least 1 %)", () => {
  const f = field({ min: { width: 20, height: 15 } });
  expect(resizeRect(box, "e", 90, 0, f)).toEqual({ x: 10, y: 10, width: 90, height: 20 });
  expect(resizeRect(box, "nw", -30, -30, f)).toEqual({ x: 0, y: 0, width: 50, height: 30 });
  expect(resizeRect(box, "e", -35, 0, f)).toEqual({ x: 10, y: 10, width: 20, height: 20 });
  expect(resizeRect(box, "n", 0, 30, f)).toEqual({ x: 10, y: 15, width: 40, height: 15 });
  expect(resizeRect(box, "w", 60, 0, field())).toEqual({ x: 49, y: 10, width: 1, height: 20 });
});

test("resizeRect: lockAspect or Shift keeps width/height, within the viewport and min", () => {
  const locked = field({ lockAspect: true });
  // The larger relative change wins: +10 % width → ×1.25.
  expect(resizeRect(box, "se", 10, 1, locked)).toEqual({ x: 10, y: 10, width: 50, height: 25 });
  // nw keeps the bottom-right corner.
  expect(resizeRect(box, "nw", -10, 0, locked)).toEqual({ x: 0, y: 5, width: 50, height: 25 });
  // Capped by the viewport: at most ×2.25 to the right (x 10 → 100).
  expect(resizeRect(box, "se", 200, 0, locked)).toEqual({ x: 10, y: 10, width: 90, height: 45 });
  // Capped by min.
  const small = field({ lockAspect: true, min: { height: 10 } });
  expect(resizeRect(box, "se", -35, 0, small)).toEqual({ x: 10, y: 10, width: 20, height: 10 });
  // Shift on a free field: same rule; an edge handle makes the other size follow.
  expect(resizeRect(box, "se", 10, 0, field(), { aspect: true })).toEqual({
    x: 10,
    y: 10,
    width: 50,
    height: 25,
  });
  expect(resizeRect(box, "e", 40, 0, field(), { aspect: true })).toEqual({
    x: 10,
    y: 10,
    width: 80,
    height: 40,
  });
});

test("resizeRect: a moving edge snaps to the canvas edges and center", () => {
  const snap = { x: 1, y: 1 };
  expect(resizeRect(box, "e", 49.4, 0, field(), { snap })).toEqual({
    x: 10,
    y: 10,
    width: 90,
    height: 20,
  });
  expect(resizeRect(box, "w", 0, 0, field(), { snap }).x).toBe(10);
  expect(resizeRect(box, "s", 0, 20.5, field(), { snap }).height).toBe(40);
});

test("nudgeRect: arrows move 1 %, Shift+arrows 10 %, inside the viewport; other keys do nothing", () => {
  expect(nudgeRect(box, "ArrowRight", false)).toEqual({ ...box, x: 11 });
  expect(nudgeRect(box, "ArrowUp", true)).toEqual({ ...box, y: 0 });
  expect(nudgeRect(box, "ArrowDown", true)).toEqual({ ...box, y: 20 });
  expect(nudgeRect(box, "ArrowLeft", true)).toEqual({ ...box, x: 0 });
  expect(nudgeRect(box, "Enter", false)).toBeUndefined();
});
