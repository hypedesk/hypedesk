// SPDX-License-Identifier: AGPL-3.0-only
import type { AlertState, DataSource, StreamEvent } from "@hypedesk/shared";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { type Db, openDb } from "../../src/db/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";

const none = { get: async () => null, set: async () => {}, delete: async () => false };
const addMarker = vi.fn(async () => {});
let api: ApiServer;
let db: Db;
let emit: (e: StreamEvent) => void;

const start = async () => {
  const bus = createBus();
  bus.addSource({
    id: "twitch:streamerbot",
    platform: "twitch",
    onMessage: () => () => {},
    onEvent: (cb: (e: StreamEvent) => void) => {
      emit = cb;
      return () => {};
    },
    onStats: () => () => {},
  } as unknown as DataSource);
  api = await startApi({ bus, secrets: new SecretStore(none), port: 0, db, addMarker });
};
beforeEach(async () => {
  addMarker.mockClear();
  db = await openDb();
  await start();
});
afterEach(async () => {
  vi.useRealTimers();
  await api.close();
  await db.destroy();
});

const send = (path: string, method = "POST", body: unknown = {}) =>
  fetch(`http://127.0.0.1:${api.port}/api/global-shortcuts${path}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(method !== "GET" && { body: JSON.stringify(body) }),
  });
const read = async () => (await send("", "GET")).json();
const alerts = async () =>
  (await (await fetch(`http://127.0.0.1:${api.port}/api/alerts`)).json()) as AlertState;

test("the desktop app gets the saved combinations, also after a restart, and its report is shown while it runs", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  expect(await read()).toEqual({ keys: {} });
  const keys = { skipAlert: "Ctrl+Alt+S", clipMarker: "F13" };
  expect((await send("", "PUT", keys)).status).toBe(204);
  await api.close();
  await start();

  const report = { registered: { clipMarker: "F13" }, failed: { skipAlert: "Ctrl+Alt+S" } };
  expect(await (await send("/sync", "POST", report)).json()).toEqual({ keys });
  expect(await read()).toEqual({ keys, app: report });
  // The app was closed: its last report says nothing any more.
  vi.setSystemTime(Date.now() + 60_000);
  expect(await read()).toEqual({ keys });
});

test("a key press skips the alert, pauses and resumes alerts, or adds a clip marker", async () => {
  for (const id of ["f1", "f2"])
    emit({ id, platform: "twitch", sourceId: "s", type: "follow", timestamp: Date.now() });
  expect((await alerts()).current?.alert.event.id).toBe("f1");
  expect((await send("/skipAlert")).status).toBe(204);
  expect((await alerts()).current?.alert.event.id).toBe("f2");

  await send("/toggleAlerts");
  expect((await alerts()).paused).toBe(true);
  await send("/toggleAlerts");
  expect((await alerts()).paused).toBe(false);

  await send("/clipMarker");
  expect(addMarker).toHaveBeenCalledOnce();
  expect((await send("/constructor")).status).toBe(404);
});

test.each([
  ["a bare key", { skipAlert: "S" }],
  ["a shortcut programs use, like copy", { skipAlert: "Ctrl+C" }],
  ["the same one for two actions", { skipAlert: "Ctrl+Alt+S", clipMarker: "Ctrl+Alt+S" }],
])("refuses %s", async (_name, keys) => {
  expect((await send("", "PUT", keys)).status).toBe(400);
  expect(await read()).toEqual({ keys: {} });
});
