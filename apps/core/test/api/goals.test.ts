// SPDX-License-Identifier: AGPL-3.0-only
import type { DataSource, Goal, StreamEvent } from "@hypedesk/shared";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { type Db, openDb } from "../../src/db/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";

const none = { get: async () => null, set: async () => {}, delete: async () => false };
let api: ApiServer;
let db: Db;
let push: (e: StreamEvent) => void;

const start = async () => {
  const bus = createBus();
  bus.addSource({
    id: "twitch:streamerbot",
    platform: "twitch",
    onMessage: () => () => {},
    onStats: () => () => {},
    onEvent: (cb: typeof push) => {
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
const list = async () => (await (await fetch(url("/api/goals"))).json()) as Goal[];
const follow = (id: string): StreamEvent => ({
  id,
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  type: "follow",
  timestamp: 1,
});

test("create, update, adjust, reset and delete over REST, kept across a restart", async () => {
  const created = await send("/api/goals", "POST", {
    title: "Follows",
    metric: "follows",
    target: 10,
  });
  expect(created.status).toBe(201);
  const goal = (await created.json()) as Goal;
  expect(goal).toMatchObject({ title: "Follows", platforms: [], current: 0, active: true });

  push(follow("f1"));
  push(follow("f1")); // duplicate: the bus drops it
  expect((await list())[0]?.current).toBe(1);

  const patched = await send(`/api/goals/${goal.id}`, "PATCH", {
    title: "New follows",
    target: 20,
  });
  expect(await patched.json()).toMatchObject({ title: "New follows", target: 20, current: 1 });
  expect(
    await (await send(`/api/goals/${goal.id}/adjust`, "POST", { by: 4 })).json(),
  ).toMatchObject({ current: 5 });

  await api.close();
  await start();
  expect(await list()).toEqual([{ ...goal, title: "New follows", target: 20, current: 5 }]);

  expect(await (await send(`/api/goals/${goal.id}/reset`, "POST")).json()).toMatchObject({
    current: 0,
  });
  expect((await send(`/api/goals/${goal.id}`, "DELETE")).status).toBe(204);
  expect(await list()).toEqual([]);
});

test("rejects invalid bodies and unknown goals", async () => {
  expect((await send("/api/goals", "POST", { title: "x", metric: "hugs", target: 1 })).status).toBe(
    400,
  );
  expect((await send("/api/goals", "POST", { title: "x", metric: "bits", target: 0 })).status).toBe(
    400,
  );
  const { id } = (await (
    await send("/api/goals", "POST", { title: "x", metric: "bits", target: 1 })
  ).json()) as Goal;
  expect((await send(`/api/goals/${id}`, "PATCH", { platforms: ["myspace"] })).status).toBe(400);
  expect((await send(`/api/goals/${id}/adjust`, "POST", { by: "1" })).status).toBe(400);
  for (const [path, method, body] of [
    ["/api/goals/nope", "PATCH", { title: "y" }],
    ["/api/goals/nope", "DELETE", undefined],
    ["/api/goals/nope/reset", "POST", undefined],
    ["/api/goals/nope/adjust", "POST", { by: 1 }],
  ] as const)
    expect([path, method, (await send(path, method, body)).status]).toEqual([path, method, 404]);
});

test("a `goals` frame is replayed on connect and sent on every change", async () => {
  const ws = new WebSocket(url("/api/ws").replace("http", "ws"));
  const frames: { data: Goal[]; replay?: boolean }[] = [];
  ws.onmessage = (e) => {
    const f = JSON.parse(String(e.data));
    if (f.type === "goals") frames.push(f);
  };
  await vi.waitFor(() => expect(frames).toEqual([{ type: "goals", data: [], replay: true }]));
  await send("/api/goals", "POST", { title: "Follows", metric: "follows", target: 10 });
  await vi.waitFor(() => expect(frames.at(-1)?.data).toMatchObject([{ current: 0 }]));
  push(follow("f2"));
  await vi.waitFor(() =>
    expect(frames.at(-1)).toEqual({
      type: "goals",
      data: [expect.objectContaining({ current: 1 })],
    }),
  );
  ws.close();
});
