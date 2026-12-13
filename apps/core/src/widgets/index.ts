// SPDX-License-Identifier: AGPL-3.0-only
// Installed overlay widgets and their instances (BRIEF §6, #308). A widget is a folder in the
// user's data dir (`widgets/<id>/`) or bundled with the core (official, read-only). An instance is
// one use of a widget with its own name, settings and URL (#313): "Alerts – horizontal".
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkValue,
  clampValue,
  type Field,
  type FieldData,
  type Fields,
  fieldsSchema,
  resolveFieldData,
  type WidgetManifest,
  widgetManifest,
} from "@hypedesk/overlay-runtime";
import type { WidgetFiles } from "./files.ts";
import { resolveMedia } from "./page.ts";

/** `widgets/` at the repo root (MIT): the official widgets, copied next to the packaged binary. */
export const OFFICIAL_WIDGETS_DIR = fileURLToPath(new URL("../../../../widgets", import.meta.url)); // boundary-ok: the core bundles the official widgets folder like the dashboard build

export interface InstalledWidget {
  manifest: WidgetManifest;
  fields: Fields;
  /** `data.json`: the widget's own values, under each instance's settings. */
  data: Record<string, unknown>;
  official: boolean;
  dir: string;
}

export interface WidgetInstance {
  id: string;
  widgetId: string;
  name: string;
  /** The instance's settings (`fields.json` values); missing → data.json → the field default. */
  data: Record<string, unknown>;
  /** The editor's preview canvas (#409); missing = horizontal. Editor-only: not the URL or OBS. */
  canvas?: Canvas;
}

export type Canvas = "horizontal" | "vertical";

export interface Issue {
  file: string;
  field?: string;
  message: string;
}

export class WidgetError extends Error {
  constructor(
    readonly code:
      | "invalid_widget"
      | "invalid_data"
      | "exists"
      | "official"
      | "unknown_widget"
      | "unknown_instance",
    readonly issues: Issue[] = [],
  ) {
    super(code);
  }
}

/** What changed, for the open overlays. */
export type WidgetChange =
  | { type: "settings"; instances: string[] }
  | { type: "reload"; instances: string[] }
  | { type: "removed"; instances: string[] };

export interface Widgets {
  list(): InstalledWidget[];
  get(id: string): InstalledWidget | undefined;
  install(files: WidgetFiles, options?: { replace?: boolean }): InstalledWidget;
  remove(id: string): void;
  setData(id: string, data: Record<string, unknown>): void;
  instances(widgetId?: string): WidgetInstance[];
  instance(id: string): WidgetInstance | undefined;
  addInstance(widgetId: string, name: string, data?: Record<string, unknown>): WidgetInstance;
  updateInstance(
    id: string,
    patch: { name?: string; data?: Record<string, unknown>; canvas?: Canvas },
  ): WidgetInstance;
  removeInstance(id: string): void;
  /**
   * The instance's `fieldData`: every field resolved, media as URLs of the widget origin. With
   * `data` (an editor draft, #411), it stands in for the instance's settings; invalid → WidgetError.
   */
  fieldData(instanceId: string, data?: Record<string, unknown>): FieldData;
}

const json = (buf: Buffer | undefined, file: string, issues: Issue[]): unknown => {
  if (!buf) return undefined;
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch (e) {
    issues.push({ file, message: `not valid JSON: ${(e as Error).message}` });
    return undefined;
  }
};
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Values for `fields`: unknown names and invalid values are issues; values `clampValue` brings into
 * range are not. Buttons keep their own value.
 */
export function checkData(fields: Fields, data: Record<string, unknown>, file: string): Issue[] {
  const issues: Issue[] = [];
  for (const [name, value] of Object.entries(data)) {
    const f = fields[name];
    const message = f ? checkValue(f, clampValue(f, value)) : "no such field";
    if (message) issues.push({ file, field: name, message });
  }
  return issues;
}

/** Validates the manifest, fields and data of a widget's files. */
export function parseWidget(files: WidgetFiles): Omit<InstalledWidget, "official" | "dir"> {
  const issues: Issue[] = [];
  const manifestJson = json(files.get("widget.json"), "widget.json", issues);
  const manifest = widgetManifest.safeParse(manifestJson);
  if (!files.has("widget.json")) issues.push({ file: "widget.json", message: "missing" });
  else if (manifestJson !== undefined && !manifest.success)
    for (const i of manifest.error.issues)
      issues.push({
        file: "widget.json",
        message: `${i.path.join(".") || "(root)"}: ${i.message}`,
      });
  if (!files.has("widget.html")) issues.push({ file: "widget.html", message: "missing" });
  const fieldsJson = json(files.get("fields.json"), "fields.json", issues) ?? {};
  const fields = fieldsSchema.safeParse(fieldsJson);
  if (!fields.success)
    for (const i of fields.error.issues)
      issues.push({
        file: "fields.json",
        message: `${i.path.join(".") || "(root)"}: ${i.message}`,
      });
  const data = json(files.get("data.json"), "data.json", issues) ?? {};
  if (!isObject(data)) issues.push({ file: "data.json", message: "expected an object" });
  else if (fields.success) issues.push(...checkData(fields.data, data, "data.json"));
  if (issues.length || !manifest.success || !fields.success || !isObject(data))
    throw new WidgetError("invalid_widget", issues);
  return { manifest: manifest.data, fields: fields.data, data };
}

const read = (dir: string): WidgetFiles => {
  const files: WidgetFiles = new Map();
  for (const name of ["widget.json", "widget.html", "fields.json", "data.json"])
    if (existsSync(join(dir, name))) files.set(name, readFileSync(join(dir, name)));
  return files;
};

const newId = () => randomBytes(6).toString("hex");

export function createWidgets({
  dir,
  officialDir = OFFICIAL_WIDGETS_DIR,
  onChange = () => {},
}: {
  /** User widgets: `<data dir>/widgets`. Also holds `instances.json`. */
  dir: string;
  officialDir?: string;
  onChange?: (change: WidgetChange) => void;
}): Widgets {
  mkdirSync(dir, { recursive: true });
  const widgets = new Map<string, InstalledWidget>();
  const load = (folder: string, official: boolean) => {
    if (!existsSync(folder)) return;
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const path = join(folder, entry.name);
      try {
        const w = parseWidget(read(path));
        if (w.manifest.id !== entry.name || (widgets.get(w.manifest.id)?.official ?? false))
          continue;
        widgets.set(w.manifest.id, { ...w, official, dir: path });
      } catch (e) {
        // Background load: the widget is left out; the log says why.
        console.warn(`Skipping widget ${path}:`, e instanceof WidgetError ? e.issues : e);
      }
    }
  };
  load(officialDir, true);
  load(dir, false);

  const instancesFile = join(dir, "instances.json");
  let instances: WidgetInstance[] = [];
  try {
    const saved = JSON.parse(readFileSync(instancesFile, "utf8"));
    if (Array.isArray(saved)) instances = saved.filter((i) => isObject(i) && isObject(i.data));
  } catch {
    // First start, or an unreadable file: start without instances.
  }
  const save = () => {
    const tmp = `${instancesFile}.tmp`;
    writeFileSync(tmp, JSON.stringify(instances, null, 2));
    renameSync(tmp, instancesFile);
  };
  const ids = (widgetId: string) =>
    instances.filter((i) => i.widgetId === widgetId).map((i) => i.id);

  const widget = (id: string) => {
    const w = widgets.get(id);
    if (!w) throw new WidgetError("unknown_widget");
    return w;
  };
  const instance = (id: string) => {
    const i = instances.find((x) => x.id === id);
    if (!i) throw new WidgetError("unknown_instance");
    return i;
  };
  const checked = (w: InstalledWidget, data: Record<string, unknown>) => {
    const issues = checkData(w.fields, data, "settings");
    if (issues.length) throw new WidgetError("invalid_data", issues);
    // Out-of-range values are stored clamped (a `rect` dragged past the edge).
    return Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, clampValue(w.fields[k] as Field, v)]),
    );
  };

  const api: Widgets = {
    list: () => [...widgets.values()],
    get: (id) => widgets.get(id),
    install(files, { replace = false } = {}) {
      const parsed = parseWidget(files);
      const id = parsed.manifest.id;
      const existing = widgets.get(id);
      if (existing?.official) throw new WidgetError("official");
      if (existing && !replace) throw new WidgetError("exists");
      const target = join(dir, id);
      const tmp = join(dir, `.tmp-${newId()}`);
      try {
        for (const [path, data] of files) {
          mkdirSync(join(tmp, path, ".."), { recursive: true });
          writeFileSync(join(tmp, path), data);
        }
        const old = join(dir, `.old-${newId()}`);
        if (existsSync(target)) renameSync(target, old);
        renameSync(tmp, target);
        rmSync(old, { recursive: true, force: true });
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
      const installed = { ...parsed, official: false, dir: target };
      widgets.set(id, installed);
      if (existing) onChange({ type: "reload", instances: ids(id) });
      else api.addInstance(id, parsed.manifest.name);
      return installed;
    },
    remove(id) {
      if (widget(id).official) throw new WidgetError("official");
      const gone = ids(id);
      instances = instances.filter((i) => i.widgetId !== id);
      save();
      widgets.delete(id);
      rmSync(join(dir, id), { recursive: true, force: true });
      onChange({ type: "removed", instances: gone });
    },
    setData(id, data) {
      const w = widget(id);
      if (w.official) throw new WidgetError("official");
      const clean = checked(w, data);
      writeFileSync(join(w.dir, "data.json"), `${JSON.stringify(clean, null, 2)}\n`);
      w.data = clean;
      onChange({ type: "settings", instances: ids(id) });
    },
    instances: (widgetId) =>
      widgetId ? instances.filter((i) => i.widgetId === widgetId) : [...instances],
    instance: (id) => instances.find((i) => i.id === id),
    addInstance(widgetId, name, data = {}) {
      const i = { id: newId(), widgetId, name, data: checked(widget(widgetId), data) };
      instances.push(i);
      save();
      return i;
    },
    updateInstance(id, patch) {
      const i = instance(id);
      if (patch.data) i.data = checked(widget(i.widgetId), patch.data);
      if (patch.name !== undefined) i.name = patch.name;
      if (patch.canvas) i.canvas = patch.canvas;
      save();
      if (patch.data) onChange({ type: "settings", instances: [id] });
      return i;
    },
    removeInstance(id) {
      instance(id);
      instances = instances.filter((i) => i.id !== id);
      save();
      onChange({ type: "removed", instances: [id] });
    },
    fieldData(instanceId, data) {
      const i = instance(instanceId);
      const w = widget(i.widgetId);
      const own = data ? checked(w, data) : i.data;
      return resolveMedia(w.fields, resolveFieldData(w.fields, { ...w.data, ...own }).fieldData);
    },
  };
  return api;
}
