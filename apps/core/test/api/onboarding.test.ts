// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, expect, test } from "vitest";
import { onboardingRoutes } from "../../src/api/onboarding.ts";
import { type Db, openDb, settings } from "../../src/db/index.ts";

let db: Db;
let app: ReturnType<typeof onboardingRoutes>;
beforeEach(async () => {
  db = await openDb();
  app = onboardingRoutes(db);
});
afterEach(() => db.destroy());

const put = (body: unknown) =>
  app.request("/", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("first launch is not done; marking it done is stored in settings", async () => {
  expect(await (await app.request("/")).json()).toEqual({ done: false });
  expect((await put({ done: true })).status).toBe(204);
  expect(await (await app.request("/")).json()).toEqual({ done: true });
  expect(await settings(db).get("onboarding.done")).toBe(true);
  expect((await put({ done: false })).status).toBe(204);
  expect(await (await app.request("/")).json()).toEqual({ done: false });
});

test("rejects anything but a boolean", async () => {
  expect((await put({ done: "yes" })).status).toBe(400);
  expect((await put({})).status).toBe(400);
});
