// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createWidgets, type WidgetChange, WidgetError } from "../../src/widgets/index.ts";
import { widgetFiles, writeWidget } from "./fixtures.ts";

let root: string;
let dir: string;
let officialDir: string;
const changes: WidgetChange[] = [];
const make = () => createWidgets({ dir, officialDir, onChange: (c) => changes.push(c) });
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "hd-widgets-"));
  dir = join(root, "widgets");
  officialDir = join(root, "official");
  changes.length = 0;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const error = (run: () => unknown) => {
  try {
    run();
  } catch (e) {
    if (e instanceof WidgetError) return { code: e.code, issues: e.issues };
    throw e;
  }
  throw new Error("expected a WidgetError");
};

test("install writes the folder and creates a first instance; settings resolve per instance", () => {
  const widgets = make();
  widgets.install(widgetFiles());
  expect(existsSync(join(dir, "hello", "assets", "a.png"))).toBe(true);
  const [first] = widgets.instances("hello");
  expect(first?.name).toBe("Hello");
  const second = widgets.addInstance("hello", "Vertical", { clip: "library:v/clip.webm" });
  expect(widgets.fieldData(second.id)).toMatchObject({
    title: "Hi",
    clip: "/library/v/clip.webm",
  });
  widgets.updateInstance(second.id, { data: { title: "Yo" } });
  expect(changes.at(-1)).toEqual({ type: "settings", instances: [second.id] });
  expect(widgets.fieldData(second.id).title).toBe("Yo");
  expect(widgets.fieldData(first?.id ?? "").title).toBe("Hi");
  // Persisted across restarts.
  expect(
    make()
      .instances()
      .map((i) => i.name),
  ).toEqual(["Hello", "Vertical"]);
});

test("the editor canvas is stored per instance, without a settings push (#409)", () => {
  const widgets = make();
  widgets.install(widgetFiles());
  const [i] = widgets.instances();
  const id = i?.id ?? "";
  expect(i?.canvas).toBeUndefined();
  const before = changes.length;
  expect(widgets.updateInstance(id, { canvas: "vertical" }).canvas).toBe("vertical");
  expect(changes.length).toBe(before);
  expect(make().instance(id)?.canvas).toBe("vertical");
});

test("data.json sits under instance settings and is validated", () => {
  const widgets = make();
  widgets.install(widgetFiles());
  const [i] = widgets.instances();
  widgets.setData("hello", { title: "From data" });
  expect(JSON.parse(readFileSync(join(dir, "hello", "data.json"), "utf8"))).toEqual({
    title: "From data",
  });
  expect(widgets.fieldData(i?.id ?? "").title).toBe("From data");
  expect(error(() => widgets.setData("hello", { color: "red;}" })).code).toBe("invalid_data");
  expect(error(() => widgets.setData("hello", { nope: 1 })).issues[0]?.message).toBe(
    "no such field",
  );
});

test("refuses invalid manifests and fields, with the issues", () => {
  const widgets = make();
  const bad = error(() =>
    widgets.install(
      widgetFiles("Bad Id", {
        "fields.json": '{"widgetFoo":{"type":"text","label":"x","value":""}}',
      }),
    ),
  );
  expect(bad.code).toBe("invalid_widget");
  expect(bad.issues.map((i) => i.file)).toEqual(["widget.json", "fields.json"]);
  expect(
    error(() => widgets.install(widgetFiles("x", { "widget.html": undefined }))).issues,
  ).toEqual([{ file: "widget.html", message: "missing" }]);
  expect(error(() => widgets.install(widgetFiles("x", { "data.json": "[" }))).code).toBe(
    "invalid_widget",
  );
  expect(existsSync(join(dir, "x"))).toBe(false);
});

test("reinstall needs replace, keeps instances and reloads them; remove drops them", () => {
  const widgets = make();
  widgets.install(widgetFiles());
  expect(error(() => widgets.install(widgetFiles())).code).toBe("exists");
  const ids = widgets.instances().map((i) => i.id);
  widgets.install(widgetFiles("hello", { "widget.html": "<p>v2</p>" }), { replace: true });
  expect(readFileSync(join(dir, "hello", "widget.html"), "utf8")).toBe("<p>v2</p>");
  expect(changes.at(-1)).toEqual({ type: "reload", instances: ids });
  widgets.remove("hello");
  expect(changes.at(-1)).toEqual({ type: "removed", instances: ids });
  expect(widgets.instances()).toEqual([]);
  expect(existsSync(join(dir, "hello"))).toBe(false);
});

test("official widgets load from the bundled folder and are read-only", () => {
  writeWidget(join(officialDir, "alert-box"), widgetFiles("alert-box"));
  writeWidget(join(dir, "alert-box"), widgetFiles("alert-box"));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  writeWidget(join(dir, "broken"), widgetFiles("broken", { "widget.json": "{" }));
  const widgets = make();
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
  expect(widgets.list().map((w) => [w.manifest.id, w.official])).toEqual([["alert-box", true]]);
  expect(widgets.get("alert-box")?.dir).toBe(join(officialDir, "alert-box"));
  expect(error(() => widgets.install(widgetFiles("alert-box"), { replace: true })).code).toBe(
    "official",
  );
  expect(error(() => widgets.remove("alert-box")).code).toBe("official");
  const i = widgets.addInstance("alert-box", "Alerts – vertical", { title: "V" });
  expect(widgets.fieldData(i.id).title).toBe("V");
});

test("rect settings are clamped into the viewport on save", () => {
  const widgets = make();
  const fields = JSON.stringify({
    box: {
      type: "rect",
      label: "Box",
      value: { x: 0, y: 0, width: 50, height: 50, anchor: "center" },
      min: { width: 10 },
    },
  });
  widgets.install(widgetFiles("boxed", { "fields.json": fields }));
  const [i] = widgets.instances("boxed");
  const saved = widgets.updateInstance(i?.id ?? "", {
    data: { box: { x: 120, y: -3, width: 1, height: 80 } },
  });
  const box = { x: 90, y: 0, width: 10, height: 80, anchor: "center" };
  expect(saved.data.box).toEqual(box);
  expect(widgets.fieldData(i?.id ?? "").box).toEqual(box);
  widgets.setData("boxed", { box: { x: 0, y: 99, width: 50, height: 50 } });
  expect(JSON.parse(readFileSync(join(dir, "boxed", "data.json"), "utf8")).box.y).toBe(50);
  expect(error(() => widgets.updateInstance(i?.id ?? "", { data: { box: { x: 1 } } })).code).toBe(
    "invalid_data",
  );
});
