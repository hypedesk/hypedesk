// SPDX-License-Identifier: AGPL-3.0-only
import type { Layout } from "@hypedesk/widget-sdk/layout";
import { expect, test, vi } from "vitest";
import { gaming } from "../../../../src/features/panel/layouts/presets.ts";
import {
  createLayoutStore,
  exportLayoutJson,
  sortedLayouts,
} from "../../../../src/features/panel/layouts/store.ts";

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
