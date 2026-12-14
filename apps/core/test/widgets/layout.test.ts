// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Where each official widget sits (#414, BRIEF §6 v25): a `box` rect field, used as-is by the
// widget so the overlay editor's handles line up with it. Its default keeps the look widgets had
// before the field existed, so saved instances without it render as before.
import { readFileSync } from "node:fs";
import { type Fields, resolveFieldData } from "@hypedesk/overlay-runtime";
import { describe, expect, it } from "vitest";
import { mountWidget, WIDGETS_DIR } from "./harness.ts";

const FULL = { x: 0, y: 0, width: 100, height: 100 };
const WIDGETS = [
  {
    id: "alert-box",
    element: "#alert",
    value: { ...FULL, anchor: "center" },
    resize: undefined,
    // Instances saved before #414 (no `box`): the alert filled the page.
    saved: { fontSize: 60, alert1_line1: "{user}!" },
  },
  {
    id: "chat",
    element: "#chat",
    value: FULL,
    resize: "both",
    saved: { maxMessages: 20 },
  },
  {
    id: "info-bar",
    element: "#box",
    value: { x: 0, y: 0, width: 100, height: 8, anchor: "top-left" },
    resize: "width",
    saved: { name: "Streamer" },
  },
  {
    id: "goals",
    element: "#goals",
    value: FULL,
    resize: undefined,
    saved: { layout: "horizontal" },
  },
] as const;

const fields = (id: string) =>
  JSON.parse(readFileSync(`${WIDGETS_DIR}${id}/fields.json`, "utf8")) as Fields;
const placement = (el: HTMLElement | null) => ({
  left: el?.style.left,
  top: el?.style.top,
  width: el?.style.width,
  height: el?.style.height,
});
const percent = (r: { x: number; y: number; width: number; height: number }) => ({
  left: `${r.x}%`,
  top: `${r.y}%`,
  width: `${r.width}%`,
  height: `${r.height}%`,
});

describe.each(WIDGETS)("$id box", ({ id, element, value, resize, saved }) => {
  const el = () => document.querySelector<HTMLElement>(element);

  it("declares a `box` rect, first in a Layout group", () => {
    const f = fields(id);
    expect(Object.keys(f)[0]).toBe("box");
    expect(f.box).toMatchObject({ type: "rect", group: "Layout", value });
    expect(f.box?.type === "rect" && f.box.resize).toBe(resize);
  });

  it("an instance saved without `box` gets the default", () => {
    const { fieldData, errors } = resolveFieldData(fields(id), saved);
    expect(errors).toEqual([]);
    expect(fieldData.box).toEqual(value);
  });

  it("the page's CSS places the element like the default before the widget loads", () => {
    const css = readFileSync(`${WIDGETS_DIR}${id}/widget.css`, "utf8");
    const rule = new RegExp(`${element}\\s*\\{[^}]*\\}`).exec(css)?.[0] ?? "";
    expect(rule).toContain("position: absolute;");
    const p = percent(value);
    for (const [prop, v] of Object.entries(p)) expect(rule).toContain(`${prop}: ${v};`);
  });

  it("places its element from the value as-is, with the anchor", () => {
    const box = { x: 10, y: 20.5, width: 30, height: 40, anchor: "bottom-right" };
    mountWidget(id, { data: { ...saved, box } }).load();
    expect(placement(el())).toEqual(percent(box));
    if ("anchor" in value) expect(el()?.dataset.anchor).toBe("bottom-right");
  });

  it("follows the box live (editor drafts and Save)", () => {
    const w = mountWidget(id, { data: saved });
    w.load();
    expect(placement(el())).toEqual(percent(value));
    const box = { x: 50, y: 60, width: 25, height: 30, anchor: "top-center" };
    w.receive("hypedesk:settings", { fieldData: { ...w.fieldData, box } });
    expect(placement(el())).toEqual(percent(box));
    if ("anchor" in value) expect(el()?.dataset.anchor).toBe("top-center");
  });
});
