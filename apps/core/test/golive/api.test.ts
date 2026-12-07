// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Db, openDb, settings } from "../../src/db/index.ts";
import { goLiveRoutes } from "../../src/golive/api.ts";
import { createGoLiveFlow, type GoLiveFlow } from "../../src/golive/flow/index.ts";
import { fakeProvider, fakeTarget, KEY, SERVER } from "./fakes.ts";

let db: Db;
let flow: GoLiveFlow;
let app: ReturnType<typeof goLiveRoutes>;
let loadToken: ReturnType<typeof vi.fn<() => Promise<void>>>;
let targets: ReturnType<typeof fakeTarget>[];
let obsUrl: string | null;
const obs = {
  url: async () => obsUrl ?? "ws://127.0.0.1:4455",
  setUrl: async (u: string | null) => {
    obsUrl = u;
  },
  test: vi.fn(async (_url?: string) => "wrong_password" as const),
};
let provider: ReturnType<typeof fakeProvider>;

beforeEach(async () => {
  provider = fakeProvider();
  db = await openDb();
  targets = [fakeTarget(), fakeTarget("clipboard")];
  flow = await createGoLiveFlow({ provider, targets: async () => targets, settings: settings(db) });
  loadToken = vi.fn<() => Promise<void>>(async () => {});
  obsUrl = null;
  app = goLiveRoutes(flow, { loadTokenFromPc: loadToken, obs });
});
afterEach(async () => {
  flow.close();
  await db.destroy();
});

const send = (path: string, method = "POST", body?: unknown) =>
  app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const go = { title: "Late night", category: { id: "", name: "Other" } };

test("enable / disable and status", async () => {
  expect(await (await app.request("/status")).json()).toEqual({ enabled: false });
  expect((await send("/enable")).status).toBe(204);
  expect(await (await app.request("/status")).json()).toMatchObject({
    enabled: true,
    access: { access: "approved" },
  });
  expect((await send("/disable")).status).toBe(204);
  expect(await (await app.request("/status")).json()).toEqual({ enabled: false });
});

test("categories search and preset GET/PUT", async () => {
  await send("/enable");
  expect(await (await app.request("/categories?q=chess")).json()).toEqual([
    { id: "42", name: "Game chess" },
  ]);
  const preset = { title: "T", category: { id: "42", name: "Chess" } };
  expect((await send("/preset", "PUT", preset)).status).toBe(204);
  expect(await (await app.request("/preset")).json()).toEqual(preset);
  expect((await send("/preset", "PUT", { title: 1 })).status).toBe(400);
});

test("start → status live → end; key never in any reply but /copy", async () => {
  await send("/enable");
  expect((await send("/start", "POST", { ...go, save: true })).status).toBe(204);
  const status = await (await app.request("/status")).text();
  expect(status).toContain('"aitum-vertical"');
  expect(status).not.toContain(KEY);
  expect((await app.request("/copy")).status).toBe(404);
  expect((await send("/end")).status).toBe(204);
});

test("copy panel for the clipboard target, not cached", async () => {
  await send("/enable");
  await send("/start", "POST", { ...go, target: "clipboard" });
  const res = await app.request("/copy");
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toEqual({ server: SERVER, key: KEY });
});

test("start errors are 409 with a message code; bad bodies are 400", async () => {
  const disabled = await send("/start", "POST", go);
  expect(disabled.status).toBe(409);
  expect(await disabled.json()).toEqual({ error: "golive.disabled" });
  await send("/enable");
  expect((await send("/start", "POST", { title: "" })).status).toBe(400);
  targets[0]?.check.mockRejectedValueOnce(new Error("OBS is not reachable"));
  const res = await send("/start", "POST", go);
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({
    error: "error.raw",
    params: { text: "OBS is not reachable" },
  });
});

test("token load-from-pc calls the provider's loader", async () => {
  expect((await send("/token/load-from-pc")).status).toBe(204);
  expect(loadToken).toHaveBeenCalled();
  loadToken.mockRejectedValueOnce(new Error("Streamlabs Desktop is not installed"));
  expect(await (await send("/token/load-from-pc")).json()).toMatchObject({
    error: "error.raw",
    params: { text: "Streamlabs Desktop is not installed" },
  });
});

test("OBS settings (#180): URL get/put/clear and connection test", async () => {
  expect(await (await app.request("/obs")).json()).toEqual({ url: "ws://127.0.0.1:4455" });
  expect((await send("/obs", "PUT", { url: "ws://192.168.1.5:4455" })).status).toBe(204);
  expect(await (await app.request("/obs")).json()).toEqual({ url: "ws://192.168.1.5:4455" });
  expect((await send("/obs", "PUT", { url: "http://x" })).status).toBe(400);
  expect((await send("/obs", "PUT", { url: null })).status).toBe(204);
  expect(obsUrl).toBeNull();
  const res = await send("/obs/test", "POST", { url: "ws://10.0.0.2:4455" });
  expect(await res.json()).toEqual({ result: "wrong_password" });
  expect(obs.test).toHaveBeenLastCalledWith("ws://10.0.0.2:4455");
  await send("/obs/test", "POST", {});
  expect(obs.test).toHaveBeenLastCalledWith(undefined);
});
