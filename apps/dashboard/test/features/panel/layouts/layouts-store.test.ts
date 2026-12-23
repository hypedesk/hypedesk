// SPDX-License-Identifier: AGPL-3.0-only
import type { Layout } from "@hypedesk/widget-sdk/layout";
import { expect, test, vi } from "vitest";
import { gaming } from "../../../../src/features/panel/layouts/presets.ts";
import {
  createLayoutStore,
  exportLayoutJson,
  sortedLayouts,
} from "../../../../src/features/panel/layouts/store.ts";
import { layoutCore } from "../../../support/layout-core.ts";

const mod: Layout = { ...gaming, name: "Mod" };

/** A core with the /api/layouts routes, backed by a map. */
function fakeCore(stored: Record<string, Layout> = {}, active: string | null = null) {
  const calls: string[] = [];
  const http = (async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname.replace("/api/layouts", "");
    const method = init?.method ?? "GET";
    calls.push(`${method} ${path || "/"}`);
    const id = path.split("/")[1] ?? "";
    if (method === "GET" && !id)
      return Response.json({
        active,
        layouts: Object.entries(stored).map(([i, l]) => ({ id: i, name: l.name, updatedAt: 1 })),
      });
    if (method === "GET") return Response.json(stored[id]);
    if (method === "PUT") stored[id] = JSON.parse(String(init?.body));
    if (method === "DELETE") delete stored[id];
    if (method === "POST") active = id;
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  return { http, calls, stored, active: () => active };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test("without a core: the preset, in memory, ready and offline", () => {
  const store = createLayoutStore({ preset: gaming });
  const s = store.get();
  expect(s).toMatchObject({ ready: true, offline: true, active: "gaming" });
  expect(s.layouts.gaming).toBe(gaming);
});

test("first run stores the preset and activates it", async () => {
  const core = fakeCore();
  const store = createLayoutStore({ preset: gaming, base: "http://core", fetch: core.http });
  expect(store.get().ready).toBe(false);
  await store.load();
  expect(store.get()).toMatchObject({ ready: true, offline: false, active: "gaming" });
  expect(core.stored.gaming).toEqual(gaming);
  expect(core.active()).toBe("gaming");
});

test("loads stored layouts and the active one; a core without the routes means offline", async () => {
  const core = fakeCore({ a: gaming, b: mod }, "b");
  const store = createLayoutStore({ preset: gaming, base: "http://core", fetch: core.http });
  await store.load();
  expect(store.get().active).toBe("b");
  expect(sortedLayouts(store.get()).map((l) => l.name)).toEqual(["Gaming", "Mod"]);

  const broken = createLayoutStore({
    preset: gaming,
    base: "http://core",
    fetch: (async () => Response.json([])) as typeof fetch,
  });
  await broken.load();
  expect(broken.get()).toMatchObject({ ready: true, offline: true, active: "gaming" });
});

test("saves, adds, activates and removes through the core", async () => {
  const core = fakeCore({ a: gaming }, "a");
  const store = createLayoutStore({
    preset: gaming,
    base: "http://core",
    fetch: core.http,
    saveDelay: 0,
  });
  await store.load();
  store.save("a", { ...gaming, name: "Renamed" });
  const id = store.add(mod, true);
  await flush();
  expect(core.stored.a?.name).toBe("Renamed");
  expect(core.stored[id]).toEqual(mod);
  expect(store.get().active).toBe(id);
  expect(core.active()).toBe(id);

  // Removing the active layout activates the first remaining one; the last one stays.
  store.remove(id);
  await flush();
  expect(core.stored[id]).toBeUndefined();
  expect(store.get().active).toBe("a");
  expect(core.active()).toBe("a");
  store.remove("a");
  expect(store.get().layouts.a).toBeDefined();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("a burst of edits within saveDelay ends in one PUT of the last layout", async () => {
  const core = fakeCore({ a: gaming }, "a");
  const store = createLayoutStore({
    preset: gaming,
    base: "http://core",
    fetch: core.http,
    saveDelay: 20,
  });
  await store.load();
  core.calls.length = 0;
  for (const name of ["One", "Two", "Three"]) store.save("a", { ...gaming, name });
  await wait(50);
  expect(core.calls).toEqual(["PUT /a"]);
  expect(core.stored.a?.name).toBe("Three");
});

test("a failed PUT is retried, later edits still reach the core, and the user is told (#209)", async () => {
  const core = fakeCore({ a: gaming }, "a");
  let down = false;
  const http = (async (url: string, init?: RequestInit) =>
    down ? new Response(null, { status: 503 }) : core.http(url, init)) as typeof fetch;
  const store = createLayoutStore({
    preset: gaming,
    base: "http://core",
    fetch: http,
    saveDelay: 0,
    retryDelay: 5,
  });
  await store.load();
  const error = vi.spyOn(console, "error").mockImplementation(() => {});

  down = true;
  store.save("a", { ...gaming, name: "During" });
  await wait(20);
  expect(store.get()).toMatchObject({
    offline: false,
    saveMessage: { code: "layoutSave.failing", params: { seconds: 1 } },
  });
  // Edits made meanwhile are kept; the latest one wins.
  store.save("a", { ...gaming, name: "Latest" });
  const id = store.add(mod);
  expect(store.get().layouts.a?.name).toBe("Latest");

  down = false;
  await wait(100);
  expect(core.stored.a?.name).toBe("Latest");
  expect(core.stored[id]).toEqual(mod);
  expect(store.get().saveMessage).toEqual({ code: "layoutSave.recovered" });
  error.mockRestore();
});

test("a write the core refuses (4xx) is not retried and the next edit still reaches the core", async () => {
  const core = fakeCore({ a: gaming }, "a");
  const calls: string[] = [];
  const http = (async (url: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Layout) : undefined;
    if (body?.name === "Bad") {
      calls.push("PUT bad");
      return Response.json({ error: "invalid_layout" }, { status: 400 });
    }
    return core.http(url, init);
  }) as typeof fetch;
  const store = createLayoutStore({
    preset: gaming,
    base: "http://core",
    fetch: http,
    saveDelay: 0,
    retryDelay: 5,
  });
  await store.load();
  const error = vi.spyOn(console, "error").mockImplementation(() => {});

  store.save("a", { ...gaming, name: "Bad" });
  await wait(20);
  expect(calls).toEqual(["PUT bad"]);
  expect(store.get().saveMessage).toEqual({ code: "layoutSave.rejected", params: { status: 400 } });

  const id = store.add(mod);
  await wait(20);
  expect(calls).toEqual(["PUT bad"]);
  expect(core.stored[id]).toEqual(mod);
  error.mockRestore();
});

test("commit writes now and resolves once the core stored it, or rejects when refused (#383)", async () => {
  const core = fakeCore({ a: gaming }, "a");
  const http = (async (url: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Layout) : undefined;
    if (body?.name === "Bad") return Response.json({ error: "invalid_layout" }, { status: 400 });
    return core.http(url, init);
  }) as typeof fetch;
  // A long saveDelay: commit does not wait for it.
  const store = createLayoutStore({
    preset: gaming,
    base: "http://core",
    fetch: http,
    saveDelay: 60_000,
  });
  await store.load();
  store.save("a", { ...gaming, name: "Pending edit" });
  await store.commit("a", mod);
  expect(core.stored.a).toEqual(mod);
  expect(store.get().layouts.a).toEqual(mod);
  await wait(5);
  expect(core.stored.a).toEqual(mod); // the older debounced edit was dropped

  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(store.commit("a", { ...gaming, name: "Bad" })).rejects.toThrow();
  error.mockRestore();
  // Without a core there is nothing to wait for.
  await expect(
    createLayoutStore({ preset: gaming }).commit("gaming", mod),
  ).resolves.toBeUndefined();
});

test("add can prefix the new id, e.g. with the preset it comes from (#383)", () => {
  const store = createLayoutStore({ preset: gaming });
  expect(store.add(mod, false, "moderator")).toMatch(/^moderator-[\w-]+$/);
});

test("export adds $schema and validates", () => {
  const json = JSON.parse(exportLayoutJson(gaming));
  expect(Object.keys(json)[0]).toBe("$schema");
  expect(json.$schema).toMatch(/layout\.schema\.json$/);
  expect(json.name).toBe("Gaming");
});

// --- Several clients (#517) ----------------------------------------------------------------------

/** Two windows on one core, both told of every write. */
async function windows(stored: Record<string, Layout>, active = "a") {
  const core = layoutCore(stored, active);
  const open = async () => {
    const store = createLayoutStore({
      preset: gaming,
      base: "http://core",
      fetch: core.fetch,
      saveDelay: 5,
      retryDelay: 5,
    });
    core.clients.add(store.reload);
    await store.load();
    return store;
  };
  return { core, a: await open(), b: await open() };
}
const notes = (text: string): Layout => ({
  ...gaming,
  widgets: { ...gaming.widgets, "notes-1": { widget: "core.quick-notes", settings: { text } } },
});

test("a layout changed in another window shows up, and does not bounce back", async () => {
  const { core, a, b } = await windows({ a: gaming, b: mod });
  a.save("a", notes("from a"));
  await vi.waitFor(() => expect(b.get().layouts.a).toEqual(notes("from a")));
  // An edit in the second window builds on the first one's.
  const mine = b.get().layouts.a as Layout;
  b.save("a", { ...mine, name: "Renamed in b" });
  await vi.waitFor(() => expect(a.get().layouts.a?.name).toBe("Renamed in b"));
  expect(core.stored.a).toEqual({ ...notes("from a"), name: "Renamed in b" });
  await wait(50);
  expect(core.writes).toEqual(["PUT a", "PUT a"]);
});

test("what did not change keeps its identity, also after the own echo", async () => {
  const { a, b } = await windows({ a: gaming });
  const [before, other] = [a.get().layouts.a as Layout, b.get().layouts.a as Layout];
  const chat = before.widgets["chat-1"];
  const next = {
    ...before,
    widgets: { ...before.widgets, "chat-1": { ...chat, settings: { x: 1 } } },
  };
  a.save("a", next as Layout);
  await vi.waitFor(() => expect(b.get().layouts.a).toEqual(next));
  await wait(30);
  expect(a.get().layouts.a).toBe(next);
  expect(b.get().layouts.a?.contexts).toBe(other.contexts);
  expect(b.get().layouts.a?.widgets["feed-1"]).toBe(other.widgets["feed-1"]);
});

test("layouts added and removed in another window follow; each window keeps the one it shows", async () => {
  const { core, a, b } = await windows({ a: gaming });
  const id = a.add(mod, true);
  await vi.waitFor(() => expect(b.get().layouts[id]).toEqual(mod));
  expect(a.get().active).toBe(id);
  expect(b.get().active).toBe("a");
  // The one it shows is gone: it falls back to another.
  b.activate(id);
  a.remove(id);
  await vi.waitFor(() => expect(b.get().layouts[id]).toBeUndefined());
  await vi.waitFor(() => expect(b.get().active).toBe("a"));
  expect(core.writes.filter((w) => w.startsWith("PUT"))).toHaveLength(1);
});

test("another window's change never replaces an edit not saved yet", async () => {
  const { core, a, b } = await windows({ a: gaming });
  // Waiting for its delay while the other window saves.
  a.save("a", notes("from a"));
  await b.commit("a", { ...gaming, name: "From b" });
  expect(a.get().layouts.a).toEqual(notes("from a"));
  await vi.waitFor(() => expect(b.get().layouts.a).toEqual(notes("from a")));
  expect(core.stored.a).toEqual(notes("from a"));

  // Failing: the edit stays while the core is away and reaches it afterwards.
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  core.fail = 503;
  a.save("a", notes("while down"));
  await wait(20);
  a.reload();
  await wait(20);
  expect(a.get().layouts.a).toEqual(notes("while down"));
  core.fail = 0;
  await vi.waitFor(() => expect(b.get().layouts.a).toEqual(notes("while down")));
  error.mockRestore();
});

test("an edit the core refused stays when the layouts are read again", async () => {
  const { core, a } = await windows({ a: gaming });
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  core.fail = 400;
  a.save("a", notes("refused"));
  await vi.waitFor(() => expect(a.get().saveMessage?.code).toBe("layoutSave.rejected"));
  core.fail = 0;
  a.reload();
  await wait(20);
  expect(a.get().layouts.a).toEqual(notes("refused"));
  error.mockRestore();
});

test("a failed load says that nothing is saved and is tried again; offline edits stay as a copy", async () => {
  const core = layoutCore({ gaming: { ...gaming, name: "Mine" }, b: mod }, "gaming");
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const store = createLayoutStore({
    preset: gaming,
    base: "http://core",
    fetch: core.fetch,
    saveDelay: 1,
    retryDelay: 20,
  });
  core.fail = 500;
  await store.load();
  expect(store.get()).toMatchObject({
    ready: true,
    offline: true,
    saveMessage: { code: "layoutSave.offline" },
  });
  store.save("gaming", notes("typed offline"));
  await wait(10);
  core.fail = 0;
  await vi.waitFor(() => expect(store.get().offline).toBe(false));
  expect(store.get().saveMessage).toBeUndefined();
  expect(store.get().active).toBe("gaming");
  expect(store.get().layouts.gaming?.name).toBe("Mine");
  await vi.waitFor(() => expect(Object.keys(core.stored)).toHaveLength(3));
  expect(core.stored.gaming?.name).toBe("Mine");
  const copy = Object.values(core.stored).find((l) => l.name === "Gaming (copy)");
  expect(copy?.widgets["notes-1"]?.settings).toEqual({ text: "typed offline" });
  // Saving works again.
  store.save("b", { ...mod, name: "Saved" });
  await vi.waitFor(() => expect(core.stored.b?.name).toBe("Saved"));
  error.mockRestore();
});
