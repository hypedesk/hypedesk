// SPDX-License-Identifier: AGPL-3.0-only
// Named layouts (#40): the dashboard's copy of the core's /api/layouts. Changes apply here first,
// then go to the core. Without a core they last for this session only; a failed write is retried.
//
// Following the other clients (#517): the core tells every client when a layout changed, the one
// that wrote it too, and `reload` reads it again.
// - A read is applied only when no local write is waiting, so it never undoes an edit; one that met
//   a write is repeated after it. Reads never write, so an own echo ends there.
// - A layout whose save the core refused keeps the local edit.
// - The last save of a layout wins, whole: two windows editing the same one are not merged.
import type { Message, Store } from "@hypedesk/widget-sdk";
import { LAYOUT_SCHEMA_URL, type Layout } from "@hypedesk/widget-sdk/layout";
import { i18n } from "../../../lib/i18n.ts";
import { sendJson } from "../../../lib/messages.ts";

export interface LayoutsState {
  ready: boolean;
  /** No core behind the store (none given, or no load worked yet): changes are not saved. */
  offline: boolean;
  /** A dashboard message code (a locale key): `layoutSave.failing` while a write is retried, then
   * `layoutSave.recovered` for a few seconds; `layoutSave.rejected` when the core refused a write,
   * `layoutSave.offline` until a first load works. */
  saveMessage?: Message;
  active: string;
  layouts: Record<string, Layout>;
}

export interface LayoutStore extends Store<LayoutsState> {
  /** Reads the core's layouts; on first run stores the preset. A failed load is tried again. */
  load(): Promise<void>;
  /** Something changed in the core (#517): reads the list and layout `id` again, or all of them. */
  reload(id?: string): void;
  activate(id: string): void;
  save(id: string, layout: Layout): void;
  /** Saves now, without the edit delay: resolves once the core stored it, rejects if it refused it. */
  commit(id: string, layout: Layout): Promise<void>;
  /** Stores a new layout and returns its id, `<prefix>-<new id>` with a prefix (see presetOf). */
  add(layout: Layout, activate?: boolean, prefix?: string): string;
  /** The last layout cannot be removed; removing the active one activates the first remaining. */
  remove(id: string): void;
}

export interface LayoutStoreOptions {
  preset: Layout;
  /** The core's origin; without it the store is in memory only. */
  base?: string;
  fetch?: typeof fetch;
  /** Edits fire on every drag; only the last one within this delay is sent. */
  saveDelay?: number;
  /** First retry delay of a failed write or read; it doubles up to 30 s. */
  retryDelay?: number;
}

const PRESET_ID = "gaming";

/** Layouts by name, for the switcher, the manager and the Alt+n shortcut. */
export const sortedLayouts = (s: LayoutsState) =>
  Object.entries(s.layouts)
    .map(([id, layout]) => ({ id, name: layout.name, layout }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

/** The file a layout is exported as: `$schema` first, so editors pick up the schema. */
export const exportLayoutJson = ({ $schema: _, ...layout }: Layout) =>
  `${JSON.stringify({ $schema: LAYOUT_SCHEMA_URL, ...layout }, null, 2)}\n`;

// Not crypto.randomUUID: it is missing outside secure contexts (the LAN mobile entry point).
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * `next`, reusing every part of `old` that is equal, whatever its key order (the core reorders
 * keys): what did not change keeps its identity, so its panels neither reload nor render again.
 */
function reuse<T>(old: unknown, next: T): T {
  if (typeof old !== "object" || typeof next !== "object" || !old || !next) return next;
  if (Array.isArray(old) !== Array.isArray(next)) return next;
  const from = old as Record<string, unknown>;
  const entries = Object.entries(next).map(([k, v]) => [k, reuse(from[k], v)] as const);
  if (entries.length === Object.keys(old).length && entries.every(([k, v]) => v === from[k]))
    return old as T;
  return (Array.isArray(next) ? entries.map(([, v]) => v) : Object.fromEntries(entries)) as T;
}

export function createLayoutStore({
  preset,
  base,
  fetch: http = globalThis.fetch,
  saveDelay = 300,
  retryDelay = 1000,
}: LayoutStoreOptions): LayoutStore {
  let state: LayoutsState = {
    ready: !base,
    offline: !base,
    active: PRESET_ID,
    layouts: { [PRESET_ID]: preset },
  };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<LayoutsState>) => {
    state = { ...state, ...patch };
    for (const cb of listeners) cb();
  };
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const call = (path: string, method = "GET", body?: unknown) =>
    sendJson(`${base}/api/layouts${path}`, method, body, { fetch: http });
  // One write at a time, in order: a new layout is stored before it is activated. A failed write
  // is retried with backoff and holds the queue, so later edits wait and are sent after it. A write
  // the core refuses (a 4xx other than 408/429, e.g. invalid_layout) is permanent: it is dropped.
  let queue = Promise.resolve();
  const latest = new Map<string, unknown>();
  let clearMessage: ReturnType<typeof setTimeout> | undefined;
  const showFor = (message: Message, ms: number) => {
    set({ saveMessage: message });
    clearTimeout(clearMessage);
    clearMessage = setTimeout(() => set({ saveMessage: undefined }), ms);
  };
  /** Resolves `false` when the core refused the write (never rejects: most callers do not wait). */
  const write = (path: string, method: string, body?: unknown): Promise<boolean> => {
    edits++;
    if (!base || state.offline) {
      void sync();
      return Promise.resolve(true);
    }
    writing++;
    const key = `${method} ${path}`;
    const token = {};
    latest.set(key, token);
    const done = queue.then(async () => {
      for (let attempt = 1, delay = retryDelay; ; attempt++, delay = Math.min(delay * 2, 30_000)) {
        // A newer write of the same layout is queued: this one is stale (the latest layout wins).
        if (latest.get(key) !== token) return true;
        try {
          await call(path, method, body);
          if (latest.get(key) === token) latest.delete(key);
          if (state.saveMessage?.code === "layoutSave.failing")
            showFor({ code: "layoutSave.recovered" }, 4000);
          return true;
        } catch (error) {
          console.error(error);
          const status = (error as { status?: number }).status;
          if (status && status < 500 && status !== 408 && status !== 429) {
            if (latest.get(key) === token) latest.delete(key);
            showFor({ code: "layoutSave.rejected", params: { status } }, 10_000);
            return false;
          }
          clearTimeout(clearMessage);
          const seconds = Math.ceil(delay / 1000);
          set({ saveMessage: { code: "layoutSave.failing", params: { seconds, attempt } } });
          await new Promise((r) => setTimeout(r, delay));
        }
      }
    });
    queue = done.then(() => {
      writing--;
      void sync();
    });
    return done;
  };
  // Edits the core does not have: not sent yet, being retried, refused, or made while offline.
  const unsaved = new Map<string, Layout>();
  const edit = (id: string, layout: Layout) => {
    edits++;
    unsaved.set(id, layout);
    set({ layouts: { ...state.layouts, [id]: layout } });
    clearTimeout(timers.get(id));
    timers.delete(id);
  };
  const put = async (id: string, layout: Layout) => {
    const { offline } = state;
    const stored = await write(`/${encodeURIComponent(id)}`, "PUT", layout);
    if (stored && !offline && unsaved.get(id) === layout) unsaved.delete(id);
    return stored;
  };
  const activate = (id: string) => {
    set({ active: id });
    write(`/${encodeURIComponent(id)}/activate`, "POST", {});
  };

  const add = (layout: Layout, prefix?: string) => {
    const id = prefix ? `${prefix}-${newId()}` : newId();
    edit(id, layout);
    void put(id, layout);
    return id;
  };

  // Reading the core (see the top of the file).
  let loaded = false;
  /** Local changes so far: a read that one of them overtook is stale. */
  let edits = 0;
  /** Writes waiting or on their way. */
  let writing = 0;
  /** The core may have something newer: everything, or these layouts. */
  let outdated: "all" | Set<string> | undefined;
  let reading = false;
  let readDelay = retryDelay;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const outdate = (id?: string) => {
    if (!id || outdated === "all") outdated = "all";
    else outdated = new Set(outdated).add(id);
  };
  const read = async (what: "all" | Set<string>) => {
    const list = (await call("")) as { active: string | null; layouts: { id: string }[] };
    if (!Array.isArray(list?.layouts)) throw new Error("unexpected /api/layouts response");
    const entries = await Promise.all(
      list.layouts.map(async ({ id }) => {
        const mine = loaded ? state.layouts[id] : undefined;
        if (mine && what !== "all" && !what.has(id)) return [id, mine] as const;
        const layout = (await call(`/${encodeURIComponent(id)}`)) as Layout;
        return [id, reuse(mine, layout)] as const;
      }),
    );
    return { active: list.active, layouts: Object.fromEntries(entries) };
  };
  const apply = ({ active, layouts }: Awaited<ReturnType<typeof read>>) => {
    const first = !loaded;
    loaded = true;
    if (Object.keys(layouts).length === 0) {
      // First run (or an emptied core): what this client has goes to the core.
      set({ ready: true, offline: false, ...(first && { saveMessage: undefined }) });
      for (const [id, layout] of Object.entries(state.layouts)) void put(id, layout);
      activate(state.active);
      return;
    }
    if (!first) {
      const next = { ...layouts, ...Object.fromEntries(unsaved) };
      const fallback =
        state.active in next ? state.active : sortedLayouts({ ...state, layouts: next })[0]?.id;
      // Each window keeps the layout it shows, unless that one is gone: a moderator switching on a
      // phone must not switch the streamer's screen.
      set({ layouts: next, active: fallback ?? state.active });
      return;
    }
    const offlineEdits = [...unsaved];
    unsaved.clear();
    const known = active && active in layouts ? { active } : undefined;
    set({ ready: true, offline: false, saveMessage: undefined, layouts, ...known });
    if (!known) activate(sortedLayouts(state)[0]?.id ?? PRESET_ID);
    // Edited while offline, starting from the preset: a copy, never over the stored layout.
    for (const [, layout] of offlineEdits)
      add({ ...layout, name: i18n.t("copyName", { name: layout.name }).slice(0, 64) });
  };
  /** Reads what is outdated, unless a local write is waiting: its end calls this again. */
  const sync = async (): Promise<void> => {
    if (!base || !outdated || reading || writing || timers.size) return;
    clearTimeout(retry);
    reading = true;
    const what = outdated;
    outdated = undefined;
    const before = edits;
    try {
      const next = await read(what);
      readDelay = retryDelay;
      if (edits === before) apply(next);
      else outdated = "all";
    } catch (error) {
      console.error(error);
      outdated = "all";
      if (!loaded) set({ ready: true, offline: true, saveMessage: { code: "layoutSave.offline" } });
      retry = setTimeout(sync, readDelay);
      readDelay = Math.min(readDelay * 2, 30_000);
      return;
    } finally {
      reading = false;
    }
    return sync();
  };

  return {
    get: () => state,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async load() {
      outdate();
      await sync();
      await queue;
    },
    reload(id) {
      outdate(id);
      void sync();
    },
    activate,
    save(id, layout) {
      edit(id, layout);
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          void put(id, layout);
        }, saveDelay),
      );
    },
    async commit(id, layout) {
      edit(id, layout);
      if (!(await put(id, layout))) throw new Error(`PUT /api/layouts/${id}: refused`);
    },
    add(layout, andActivate = false, prefix) {
      const id = add(layout, prefix);
      if (andActivate) activate(id);
      return id;
    },
    remove(id) {
      if (!(id in state.layouts) || Object.keys(state.layouts).length < 2) return;
      clearTimeout(timers.get(id));
      timers.delete(id);
      unsaved.delete(id);
      const { [id]: _, ...layouts } = state.layouts;
      set({ layouts });
      write(`/${encodeURIComponent(id)}`, "DELETE");
      if (state.active === id) activate(sortedLayouts(state)[0]?.id ?? PRESET_ID);
    },
  };
}
