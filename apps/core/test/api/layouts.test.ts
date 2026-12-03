// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, expect, test } from "vitest";
import { startApi } from "../../src/api/index.ts";
import { layoutRoutes } from "../../src/api/layouts.ts";
import { createBus } from "../../src/bus/index.ts";
import { type Db, openDb, settings } from "../../src/db/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";

const layout = (name: string) => ({
  name,
  widgets: { "chat-1": { widget: "core.chat", settings: {} } },
  contexts: { desktop: { root: { tabs: ["chat-1"] } } },
});

let db: Db;
let app: ReturnType<typeof layoutRoutes>;
beforeEach(async () => {
  db = await openDb();
  app = layoutRoutes(db);
});
afterEach(() => db.destroy());

const send = (path: string, method: string, body?: unknown) =>
  app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const list = async () => (await app.request("/")).json();

test("starts empty, then saves, lists by name, reads and replaces layouts", async () => {
  expect(await list()).toEqual({ active: null, layouts: [] });
  expect((await send("/b", "PUT", layout("Mod"))).status).toBe(204);
  expect((await send("/a", "PUT", layout("Gaming"))).status).toBe(204);
  const { layouts } = await list();
  expect(layouts.map((l: { id: string; name: string }) => [l.id, l.name])).toEqual([
    ["a", "Gaming"],
    ["b", "Mod"],
  ]);
  expect(typeof layouts[0].updatedAt).toBe("number");
  // Rename = save under the same id.
  await send("/b", "PUT", layout("Just Chatting"));
  expect(await (await app.request("/b")).json()).toEqual(layout("Just Chatting"));
  expect((await app.request("/missing")).status).toBe(404);
});

test("rejects invalid layouts and ids with path: message errors", async () => {
  const res = await send("/a", "PUT", { ...layout("x"), contexts: {} });
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({
    error: "invalid_layout",
    errors: [expect.stringMatching(/^contexts\.desktop: /)],
  });
  expect((await send("/a%20b", "PUT", layout("x"))).status).toBe(400);
  expect((await list()).layouts).toEqual([]);
});

test("activates, and deleting the active layout clears it", async () => {
  await send("/a", "PUT", layout("Gaming"));
  expect((await send("/missing/activate", "POST", {})).status).toBe(404);
  expect((await send("/a/activate", "POST", {})).status).toBe(204);
  expect((await list()).active).toBe("a");
  expect(await settings(db).get("layouts.active")).toBe("a");
  expect((await send("/a", "DELETE")).status).toBe(204);
  expect(await list()).toEqual({ active: null, layouts: [] });
  expect((await send("/a", "DELETE")).status).toBe(404);
});

test("the core API serves the routes when given a database", async () => {
  const api = await startApi({ bus: createBus(), secrets: new SecretStore(), port: 0, db });
  try {
    const base = `http://127.0.0.1:${api.port}/api/layouts`;
    const put = await fetch(`${base}/a`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(layout("Gaming")),
    });
    expect(put.status).toBe(204);
    expect((await (await fetch(base)).json()).layouts).toHaveLength(1);
  } finally {
    await api.close();
  }
});
