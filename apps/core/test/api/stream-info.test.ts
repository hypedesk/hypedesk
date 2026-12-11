// SPDX-License-Identifier: AGPL-3.0-only
import type { DataSource, StreamInfo, StreamInfoUpdate } from "@hypedesk/shared";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { type Db, openDb } from "../../src/db/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";

const none = { get: async () => null, set: async () => {}, delete: async () => false };
let api: ApiServer;
let db: Db;
let push: (i: StreamInfoUpdate) => void;

const start = async () => {
  const bus = createBus();
  bus.addSource({
    id: "twitch:streamerbot",
    platform: "twitch",
    onMessage: () => () => {},
    onEvent: () => () => {},
    onStats: () => () => {},
    onStreamInfo: (cb: typeof push) => {
      push = cb;
      return () => {};
    },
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
const send = (path: string, method: string, body?: unknown) =>
  fetch(url(path), {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const state = async () => (await (await fetch(url("/api/stream-info"))).json()) as StreamInfo;

test("a `streamInfo` frame is replayed on connect and sent on every change", async () => {
  const ws = new WebSocket(url("/api/ws").replace("http", "ws"));
  const frames: { data: StreamInfo; replay?: boolean }[] = [];
  ws.onmessage = (e) => {
    const f = JSON.parse(String(e.data));
    if (f.type === "streamInfo") frames.push(f);
  };
  await vi.waitFor(() =>
    expect(frames).toEqual([
      { type: "streamInfo", data: { mainPlatform: "twitch", platforms: {} }, replay: true },
    ]),
  );
  push({ platform: "twitch", category: "Celeste", title: "Any%", updatedAt: 1 });
  await vi.waitFor(() =>
    expect(frames.at(-1)).toEqual({
      type: "streamInfo",
      data: {
        game: "Celeste",
        title: "Any%",
        mainPlatform: "twitch",
        platforms: { twitch: { category: "Celeste", title: "Any%", updatedAt: 1 } },
      },
    }),
  );
  ws.close();
});

test("override and main platform over REST, kept across a restart", async () => {
  push({ platform: "twitch", category: "Celeste", updatedAt: 1 });
  api.streamInfo.update({ platform: "tiktok", category: "Hades", title: "TikTok", updatedAt: 2 });
  expect(await send("/api/stream-info/main", "PUT", { platform: "tiktok" })).toHaveProperty(
    "status",
    204,
  );
  expect(await state()).toMatchObject({ game: "Hades", title: "TikTok", mainPlatform: "tiktok" });
  expect((await send("/api/stream-info/override", "PUT", { game: " Hollow Knight " })).status).toBe(
    204,
  );
  expect(await state()).toMatchObject({
    game: "Hollow Knight",
    override: { game: "Hollow Knight" },
  });

  await api.close();
  await start();
  expect(await state()).toMatchObject({ game: "Hollow Knight", mainPlatform: "tiktok" });
  expect((await state()).platforms.twitch).toEqual({ category: "Celeste", updatedAt: 1 });

  expect((await send("/api/stream-info/override", "DELETE")).status).toBe(204);
  expect(await state()).toMatchObject({ game: "Hades" });
  expect((await state()).override).toBeUndefined();
});

test("rejects an invalid main platform or override", async () => {
  expect((await send("/api/stream-info/main", "PUT", { platform: "youtube" })).status).toBe(400);
  expect((await send("/api/stream-info/override", "PUT", { game: "x".repeat(201) })).status).toBe(
    400,
  );
  expect((await send("/api/stream-info/override", "PUT", {})).status).toBe(400);
});
