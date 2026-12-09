// SPDX-License-Identifier: AGPL-3.0-only
import type { AlertState, DataSource, StreamEvent } from "@hypedesk/shared";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DEFAULT_ALERT_CONFIG } from "../../src/alerts/index.ts";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { type Db, openDb, settings } from "../../src/db/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";

const none = { get: async () => null, set: async () => {}, delete: async () => false };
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
  api = await startApi({ bus, secrets: new SecretStore(none), port: 0, db });
};
beforeEach(async () => {
  db = await openDb();
  await start();
});
afterEach(async () => {
  await api.close();
  await db.destroy();
});

const url = (path: string) => `http://127.0.0.1:${api.port}${path}`;
const send = (path: string, method = "POST", body: unknown = {}) =>
  fetch(url(path), {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const follow = (id: string): StreamEvent => ({
  id,
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  type: "follow",
  timestamp: Date.now(),
});
const state = async () => (await (await fetch(url("/api/alerts"))).json()) as AlertState;

test("the queue state goes out as an `alerts` frame on connect and on every change", async () => {
  const ws = new WebSocket(url("/api/ws").replace("http", "ws"));
  const frames: AlertState[] = [];
  ws.onmessage = (e) => {
    const f = JSON.parse(String(e.data));
    if (f.type === "alerts") frames.push(f.data);
  };
  await vi.waitFor(() => expect(frames).toEqual([{ paused: false, queue: [], history: [] }]));
  emit(follow("f1"));
  await vi.waitFor(() => expect(frames.at(-1)?.current?.alert.event.id).toBe("f1"));
  ws.close();
});

test("pause, resume, skip, clear and replay act on the queue", async () => {
  emit(follow("f1"));
  emit(follow("f2"));
  emit(follow("f3"));
  expect((await send("/api/alerts/pause")).status).toBe(204);
  expect((await state()).paused).toBe(true);
  expect((await send("/api/alerts/skip")).status).toBe(204);
  expect((await state()).current).toBeUndefined();
  expect((await send("/api/alerts/resume")).status).toBe(204);
  expect((await state()).current?.alert.event.id).toBe("f2");
  expect((await send("/api/alerts/clear")).status).toBe(204);
  expect((await state()).queue).toEqual([]);
  const past = (await state()).history[0]?.id ?? "";
  expect((await send(`/api/alerts/replay/${encodeURIComponent(past)}`)).status).toBe(204);
  expect((await state()).queue[0]?.event.id).toBe("f1");
  expect((await send("/api/alerts/replay/nope")).status).toBe(404);
});

test("the config is validated, applied and kept across restarts", async () => {
  expect(await (await fetch(url("/api/alerts/config"))).json()).toEqual(DEFAULT_ALERT_CONFIG);
  expect((await send("/api/alerts/config", "PUT", { minDiamonds: -1 })).status).toBe(400);
  const config = { ...DEFAULT_ALERT_CONFIG, types: { ...DEFAULT_ALERT_CONFIG.types, twitch: [] } };
  expect((await send("/api/alerts/config", "PUT", config)).status).toBe(204);
  emit(follow("f1"));
  expect((await state()).current).toBeUndefined();
  await api.close();
  await start();
  expect(await (await fetch(url("/api/alerts/config"))).json()).toEqual(config);
});

test("a stored config that no longer validates falls back to the defaults", async () => {
  await api.close();
  await settings(db).set("alerts.config", { types: "bogus" });
  await start();
  expect(await (await fetch(url("/api/alerts/config"))).json()).toEqual(DEFAULT_ALERT_CONFIG);
});
