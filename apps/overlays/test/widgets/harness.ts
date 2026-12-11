// SPDX-License-Identifier: AGPL-3.0-only
// Runs an official overlay widget (`widgets/<id>/`) in happy-dom without the core: its fields.json
// defaults (plus overrides) fill the `{{field}}` placeholders, `HypeDesk` is a fake, and the test
// dispatches the runtime's window events by hand. The real server and runtime are covered by
// e2e/widgets.spec.ts. Use with `// @vitest-environment happy-dom`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";

// happy-dom replaces the global URL, so paths stay strings.
export const WIDGETS_DIR = `${join(import.meta.dirname, "../../../../widgets")}/`; // boundary-ok: the official widgets are plain files, not a package

const read = (id: string, file: string) => readFileSync(`${WIDGETS_DIR}${id}/${file}`, "utf8");

/** The defaults of a widget's fields.json. */
export function defaults(id: string): Record<string, unknown> {
  const fields = JSON.parse(read(id, "fields.json")) as Record<string, { value: unknown }>;
  return Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.value]));
}

const fill = (source: string, data: Record<string, unknown>) =>
  source.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (m, name: string) =>
    Object.hasOwn(data, name) ? String(data[name]) : m,
  );

export interface LoadedWidget {
  root: HTMLElement;
  hypedesk: {
    resumeQueue: ReturnType<typeof vi.fn>;
    store: { get: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn> };
  };
  fieldData: Record<string, unknown>;
  emit(type: "onWidgetLoad" | "onEventReceived" | "onSessionUpdate", detail: unknown): void;
  /** `onEventReceived` with this listener and event. */
  receive(listener: string, event: unknown): void;
}

/**
 * Mounts `widgets/<id>` into the document and runs its widget.js against a private event target,
 * so listeners never leak between tests. Call `emit("onWidgetLoad", …)` (or `load()`) next.
 */
export function mountWidget(
  id: string,
  { data = {}, lang = "en" }: { data?: Record<string, unknown>; lang?: string } = {},
): LoadedWidget & { load(extra?: Record<string, unknown>): void } {
  const fieldData = { ...defaults(id), ...data };
  document.documentElement.lang = lang;
  document.head.innerHTML = `<style>${fill(read(id, "widget.css"), fieldData)}</style>`;
  document.body.innerHTML = fill(read(id, "widget.html"), fieldData);
  const target = new EventTarget();
  const win = new Proxy(target, {
    get: (t, p) => {
      if (p in t) {
        const v = (t as unknown as Record<PropertyKey, unknown>)[p];
        return typeof v === "function" ? v.bind(t) : v;
      }
      const v = (window as unknown as Record<PropertyKey, unknown>)[p];
      return typeof v === "function" ? v.bind(window) : v;
    },
  });
  const hypedesk = {
    resumeQueue: vi.fn(async () => {}),
    store: { get: vi.fn(async () => undefined), set: vi.fn(async () => {}) },
    sanitize: (s: string) => s,
    getOverlayStatus: () => ({ connected: true }),
  };
  new Function("window", "HypeDesk", fill(read(id, "widget.js"), fieldData))(win, hypedesk);
  const emit: LoadedWidget["emit"] = (type, detail) =>
    target.dispatchEvent(new CustomEvent(type, { detail }));
  return {
    root: document.body,
    hypedesk,
    fieldData,
    emit,
    receive: (listener, event) => emit("onEventReceived", { listener, event }),
    load: (extra = {}) =>
      emit("onWidgetLoad", {
        fieldData,
        channel: {},
        session: {
          totals: {},
          top: {},
          viewers: {},
          goals: [],
        },
        recents: [],
        messages: [],
        currency: { code: "USD", symbol: "$" },
        instance: { id: "i1", name: "Test", widgetId: id },
        ...extra,
      }),
  };
}
