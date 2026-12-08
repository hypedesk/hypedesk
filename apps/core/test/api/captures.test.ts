// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, expect, test } from "vitest";
import { captureRoutes } from "../../src/api/captures.ts";
import { type Db, openDb, settings } from "../../src/db/index.ts";

let db: Db;
let app: ReturnType<typeof captureRoutes>;
let reconnected: string[];
beforeEach(async () => {
  db = await openDb();
  reconnected = [];
  app = captureRoutes(db, {
    dir: "/data/captures",
    reconnect: async (id) => void reconnected.push(id),
  });
});
afterEach(() => db.destroy());

const put = (body: unknown) =>
  app.request("/", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("captures are on by default; switching them off is stored in settings", async () => {
  const get = async () => (await (await app.request("/")).json()).enabled;
  expect(await get()).toBe(true);
  expect((await put({ enabled: false })).status).toBe(204);
  expect(await get()).toBe(false);
  expect(await settings(db).get("captures.enabled")).toBe(false);
  expect((await put({ enabled: true })).status).toBe(204);
  expect(await get()).toBe(true);
  expect(reconnected).toEqual([]);
});

test("session recording is off by default, shows its folder, and reconnects YouTube on change (#264)", async () => {
  expect(await (await app.request("/")).json()).toEqual({
    enabled: true,
    recording: false,
    dir: "/data/captures",
  });
  expect((await put({ recording: true })).status).toBe(204);
  expect(await settings(db).get("captures.session")).toBe(true);
  expect((await (await app.request("/")).json()).recording).toBe(true);
  // The YouTube connection subscribes to every event only while recording.
  expect(reconnected).toEqual(["youtube:streamerbot"]);
  await put({ recording: true });
  expect(reconnected).toHaveLength(1);
  await put({ recording: false });
  expect(reconnected).toHaveLength(2);
});

test("rejects anything but a boolean", async () => {
  expect((await put({ enabled: "yes" })).status).toBe(400);
  expect((await put({})).status).toBe(400);
  expect((await put({ recording: 1 })).status).toBe(400);
});
