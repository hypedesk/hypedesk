// SPDX-License-Identifier: AGPL-3.0-only
// Named layouts (#40): the dashboard's copy of the core's /api/layouts. Changes apply here first,
// then go to the core. Without a core they last for this session only; a failed write is retried.
import type { Message, Store } from "@hypedesk/widget-sdk";
import { LAYOUT_SCHEMA_URL, type Layout } from "@hypedesk/widget-sdk/layout";

export interface LayoutsState {
  ready: boolean;
  /** No core behind the store (none given, or the first load failed): changes are not saved. */
  offline: boolean;
  /** A dashboard message code (a locale key): `layoutSave.failing` while a write is retried, then
   * `layoutSave.recovered` for a few seconds; `layoutSave.rejected` when the core refused a write. */
  saveMessage?: Message;
  active: string;
  layouts: Record<string, Layout>;
}

export interface LayoutStore extends Store<LayoutsState> {
  /** Reads the core's layouts; on first run stores the preset. */
  load(): Promise<void>;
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
  /** First retry delay of a failed write; it doubles up to 30 s. */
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

  const call = async (path: string, method = "GET", body?: unknown) => {
    const res = await http(`${base}/api/layouts${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok)
      throw Object.assign(new Error(`${method} /api/layouts${path}: ${res.status}`), {
        status: res.status,
      });
    return res;
  };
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
    if (!base || state.offline) return Promise.resolve(true);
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
    queue = done.then(() => {});
    return done;
  };
  const put = (id: string, layout: Layout) => write(`/${encodeURIComponent(id)}`, "PUT", layout);
  const activate = (id: string) => {
    set({ active: id });
    write(`/${encodeURIComponent(id)}/activate`, "POST", {});
  };

  return {
    get: () => state,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async load() {
      if (!base) return;
      try {
        const list = (await (await call("")).json()) as {
          active: string | null;
          layouts: { id: string }[];
        };
        if (!Array.isArray(list?.layouts)) throw new Error("unexpected /api/layouts response");
        if (list.layouts.length === 0) {
          set({ ready: true, offline: false });
          put(PRESET_ID, preset);
          activate(PRESET_ID);
          return await queue;
        }
        const entries = await Promise.all(
          list.layouts.map(async ({ id }) => {
            const layout = (await (await call(`/${encodeURIComponent(id)}`)).json()) as Layout;
            return [id, layout] as const;
          }),
        );
        const layouts = Object.fromEntries(entries);
        set({ ready: true, offline: false, layouts });
        const first = sortedLayouts(state)[0]?.id ?? PRESET_ID;
        if (list.active && list.active in layouts) set({ active: list.active });
        else activate(first);
      } catch (error) {
        console.error(error);
        set({ ready: true, offline: true });
      }
    },
    activate,
    save(id, layout) {
      set({ layouts: { ...state.layouts, [id]: layout } });
      clearTimeout(timers.get(id));
      timers.set(
        id,
        setTimeout(() => put(id, layout), saveDelay),
      );
    },
    async commit(id, layout) {
      set({ layouts: { ...state.layouts, [id]: layout } });
      clearTimeout(timers.get(id));
      if (!(await put(id, layout))) throw new Error(`PUT /api/layouts/${id}: refused`);
    },
    add(layout, andActivate = false, prefix) {
      const id = prefix ? `${prefix}-${newId()}` : newId();
      set({ layouts: { ...state.layouts, [id]: layout } });
      put(id, layout);
      if (andActivate) activate(id);
      return id;
    },
    remove(id) {
      if (!(id in state.layouts) || Object.keys(state.layouts).length < 2) return;
      clearTimeout(timers.get(id));
      const { [id]: _, ...layouts } = state.layouts;
      set({ layouts });
      write(`/${encodeURIComponent(id)}`, "DELETE");
      if (state.active === id) activate(sortedLayouts(state)[0]?.id ?? PRESET_ID);
    },
  };
}
