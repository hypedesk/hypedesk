// SPDX-License-Identifier: AGPL-3.0-only
// The overlay editor's handles (BRIEF §6, v25, #413): moving, resizing and nudging a `rect` value
// in percent of the canvas. Boxes stay inside the viewport; resizing respects the field's `resize`,
// `lockAspect` and `min`, Shift keeps the aspect ratio, and edges snap to the canvas edges and center.
import type { Field, RectValue } from "@hypedesk/overlay-runtime";

type RectField = Extract<Field, { type: "rect" }>;
export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
/** How close (in percent, per axis) an edge must be to 0, 50 or 100 to snap; none without it. */
export type Snap = { x: number; y: number };

const ALL: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const CORNERS: Handle[] = ["nw", "ne", "se", "sw"];
const TARGETS = [0, 50, 100];
/** Handles never shrink a box below this, so it can still be grabbed. */
const MIN_SIZE = 1;

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);
const round = (n: number) => Math.round(n * 100) / 100;

/** The handles a field allows: its `resize` axis, and only corners when the aspect is locked. */
export function handlesFor(f: RectField): Handle[] {
  switch (f.resize ?? "both") {
    case "none":
      return [];
    case "width":
      return ["e", "w"];
    case "height":
      return ["n", "s"];
    default:
      return f.lockAspect ? CORNERS : ALL;
  }
}

/** Rounded to 0.01 % without leaving the viewport. */
function fit<T extends RectValue>(r: T): T {
  const width = round(r.width);
  const height = round(r.height);
  return {
    ...r,
    x: Math.min(round(r.x), 100 - width),
    y: Math.min(round(r.y), 100 - height),
    width,
    height,
  };
}

/** The shift that brings the closest of `points` onto 0, 50 or 100, if within `tolerance`. */
function snapShift(points: number[], tolerance: number): number {
  let best = 0;
  let distance = tolerance;
  for (const p of points)
    for (const t of TARGETS)
      if (Math.abs(t - p) <= distance) {
        distance = Math.abs(t - p);
        best = t - p;
      }
  return best;
}

const snapPoint = (p: number, tolerance: number | undefined) =>
  tolerance === undefined ? p : p + snapShift([p], tolerance);

/** The box moved by `dx`, `dy` percent, snapped, inside the viewport. */
export function moveRect<T extends RectValue>(r: T, dx: number, dy: number, snap?: Snap): T {
  let x = clamp(r.x + dx, 0, 100 - r.width);
  let y = clamp(r.y + dy, 0, 100 - r.height);
  if (snap) {
    x += snapShift([x, x + r.width / 2, x + r.width], snap.x);
    y += snapShift([y, y + r.height / 2, y + r.height], snap.y);
  }
  return fit({ ...r, x, y });
}

/**
 * The box resized by dragging `handle` by `dx`, `dy` percent. The opposite edges stay. With
 * `aspect` (Shift) or `lockAspect`, width/height is kept: the larger relative change wins, and an
 * edge handle makes the other size follow from the top or left edge.
 */
export function resizeRect<T extends RectValue>(
  r: T,
  handle: Handle,
  dx: number,
  dy: number,
  f: RectField,
  { aspect = false, snap }: { aspect?: boolean; snap?: Snap } = {},
): T {
  const minW = Math.max(f.min?.width ?? 0, MIN_SIZE);
  const minH = Math.max(f.min?.height ?? 0, MIN_SIZE);
  const right = r.x + r.width;
  const bottom = r.y + r.height;
  let left = r.x;
  let top = r.y;
  let r2 = right;
  let b2 = bottom;
  const keep = (aspect || f.lockAspect === true) && r.width > 0 && r.height > 0;
  const tol = keep ? undefined : snap;
  if (handle.includes("w")) left = clamp(snapPoint(left + dx, tol?.x), 0, right - minW);
  if (handle.includes("e")) r2 = clamp(snapPoint(right + dx, tol?.x), left + minW, 100);
  if (handle.includes("n")) top = clamp(snapPoint(top + dy, tol?.y), 0, bottom - minH);
  if (handle.includes("s")) b2 = clamp(snapPoint(bottom + dy, tol?.y), top + minH, 100);
  if (!keep) return fit({ ...r, x: left, y: top, width: r2 - left, height: b2 - top });

  const horizontal = handle.includes("e") || handle.includes("w");
  const vertical = handle.includes("n") || handle.includes("s");
  const sw = (r2 - left) / r.width;
  const sh = (b2 - top) / r.height;
  let s = !vertical ? sw : !horizontal ? sh : Math.abs(sw - 1) >= Math.abs(sh - 1) ? sw : sh;
  // Room from the fixed corner (or the top/left edge for an edge handle) to the viewport's edge.
  const maxW = handle.includes("w") ? right : 100 - r.x;
  const maxH = handle.includes("n") ? bottom : 100 - r.y;
  const lo = Math.max(minW / r.width, minH / r.height);
  const hi = Math.min(maxW / r.width, maxH / r.height);
  s = Math.min(Math.max(s, lo), hi);
  const width = r.width * s;
  const height = r.height * s;
  return fit({
    ...r,
    x: handle.includes("w") ? right - width : r.x,
    y: handle.includes("n") ? bottom - height : r.y,
    width,
    height,
  });
}

const STEPS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** An arrow key moves 1 %, with Shift 10 %; undefined for any other key. */
export function nudgeRect<T extends RectValue>(r: T, key: string, shift: boolean): T | undefined {
  const step = STEPS[key];
  if (!step) return undefined;
  const by = shift ? 10 : 1;
  return moveRect(r, step[0] * by, step[1] * by);
}
