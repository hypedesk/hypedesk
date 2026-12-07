// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, expect, test } from "vitest";
import { captureRoutes } from "../../src/api/captures.ts";
import { type Db, openDb, settings } from "../../src/db/index.ts";

let db: Db;
let app: ReturnType<typeof captureRoutes>;
beforeEach(async () => {
  db = await openDb();
  app = captureRoutes(db);
});
afterEach(() => db.destroy());

const put = (body: unknown) =>
  app.request("/", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("captures are on by default; switching them off is stored in settings", async () => {
  expect(await (await app.request("/")).json()).toEqual({ enabled: true });
  expect((await put({ enabled: false })).status).toBe(204);
  expect(await (await app.request("/")).json()).toEqual({ enabled: false });
  expect(await settings(db).get("captures.enabled")).toBe(false);
  expect((await put({ enabled: true })).status).toBe(204);
  expect(await (await app.request("/")).json()).toEqual({ enabled: true });
});

test("rejects anything but a boolean", async () => {
  expect((await put({ enabled: "yes" })).status).toBe(400);
  expect((await put({})).status).toBe(400);
});
