// SPDX-License-Identifier: AGPL-3.0-only
import type { DataSource, Poll } from "@hypedesk/shared";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { MessageError } from "../../src/messages.ts";
import { SecretStore } from "../../src/secrets/index.ts";

const none = { get: async () => null, set: async () => {}, delete: async () => false };
let api: ApiServer;
let push: (p: Poll) => void;
let run: ReturnType<typeof vi.fn>;
let source: Record<string, unknown>;

const poll: Poll = {
  kind: "poll",
  platform: "twitch",
  id: "p1",
  title: "Next?",
  status: "active",
  choices: [
    { id: "a", title: "A", votes: 1, points: 0 },
    { id: "b", title: "B", votes: 2, points: 0 },
  ],
  updatedAt: 1,
};

beforeEach(async () => {
  const bus = createBus();
  run = vi.fn(async () => {});
  source = {
    id: "twitch:streamerbot",
    platform: "twitch",
    capabilities: { polls: true },
    poll: run,
    onMessage: () => () => {},
    onEvent: () => () => {},
    onStats: () => () => {},
    onPoll: (cb: (p: Poll) => void) => {
      push = cb;
      return () => {};
    },
  };
  bus.addSource(source as unknown as DataSource);
  api = await startApi({ bus, secrets: new SecretStore(none), port: 0 });
});
afterEach(() => api.close());

const url = (path: string) => `http://127.0.0.1:${api.port}${path}`;
const post = (body: unknown) =>
  fetch(url("/api/polls"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const create = {
  op: "pollCreate",
  title: " Next? ",
  choices: ["A", "B"],
  duration: 60,
};

test("the active poll is served over REST and as a `polls` frame", async () => {
  const ws = new WebSocket(url("/api/ws").replace("http", "ws"));
  const frames: unknown[] = [];
  ws.onmessage = (e) => {
    const f = JSON.parse(String(e.data));
    if (f.type === "polls") frames.push(f);
  };
  await vi.waitFor(() => expect(frames).toEqual([{ type: "polls", data: {}, replay: true }]));
  push(poll);
  await vi.waitFor(() => expect(frames).toHaveLength(2));
  expect(frames[1]).toEqual({ type: "polls", data: { poll } });
  expect(await (await fetch(url("/api/polls"))).json()).toEqual({ poll });
  ws.close();
});

test("runs a validated action on Twitch's action source", async () => {
  expect((await post(create)).status).toBe(204);
  expect(run).toHaveBeenCalledWith({ ...create, title: "Next?" });
});

test("rejects what Twitch would refuse", async () => {
  for (const bad of [
    { ...create, title: "x".repeat(61) },
    { ...create, choices: ["A"] },
    { ...create, choices: ["A", "B", "C", "D", "E", "F"] },
    { ...create, choices: ["A", "x".repeat(26)] },
    { ...create, choices: ["A", "B\nC"] },
    { ...create, duration: 14 },
    { op: "predictionCreate", title: "x".repeat(46), choices: ["Y", "N"], duration: 60 },
    { op: "predictionResolve", id: "q1" },
  ])
    expect((await post(bad)).status).toBe(400);
  expect(run).not.toHaveBeenCalled();
});

test("a disabled capability answers with its reason", async () => {
  const outdated = { code: "streamerbot.bridgeOutdated", params: { action: "HypeDesk Bridge" } };
  Object.assign(source, { capabilities: { polls: false }, unsupported: { polls: outdated } });
  const res = await post(create);
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ error: outdated.code, params: outdated.params });
});

test("the source's error comes back coded", async () => {
  run.mockRejectedValueOnce(new MessageError("polls.refused"));
  const res = await post(create);
  expect(res.status).toBe(502);
  expect(await res.json()).toEqual({ error: "polls.refused" });
});
