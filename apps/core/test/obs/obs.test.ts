// SPDX-License-Identifier: AGPL-3.0-only
// OBS connection and widget state (#62) against the fake obs-websocket v5 server.
import { beforeEach, expect, test } from "vitest";
import { obsRoutes } from "../../src/api/obs.ts";
import { createObsControl } from "../../src/obs/index.ts";
import type { Timers } from "../../src/sources/reconnect.ts";
import { FakeObs, obs, PASSWORD, resetFakeObs } from "../support/fake-obs.ts";

/** Timers run only when the test says so. */
function manualTimers() {
  const pending = new Map<number, () => void>();
  let n = 0;
  const timers: Timers = {
    setTimeout: (fn) => {
      pending.set(++n, fn);
      return n;
    },
    clearTimeout: (id) => void pending.delete(id as number),
  };
  const runAll = () => {
    const fns = [...pending.values()];
    pending.clear();
    for (const fn of fns) fn();
  };
  return { timers, pending, runAll };
}

let clock: number;
let password: string | null;
let t: ReturnType<typeof manualTimers>;
const tick = () => new Promise((r) => setTimeout(r, 0));

function control() {
  return createObsControl({
    url: async () => "ws://fake:4455",
    secrets: { get: async () => password },
    WebSocket: FakeObs as never,
    timers: t.timers,
    random: () => 0,
    now: () => clock,
  });
}

beforeEach(() => {
  resetFakeObs();
  clock = 1_000_000;
  password = PASSWORD;
  t = manualTimers();
});

test("connected: scenes in OBS order, the current one, stream/record status and stats", async () => {
  const c = control();
  await c.connect();
  const s = await c.state();
  expect(s.status).toBe("connected");
  expect(s.scenes).toEqual(["Gameplay", "BRB"]);
  expect(s.currentScene).toBe("Gameplay");
  expect(s.streaming).toBe(false);
  expect(s.recording).toBe(false);
  expect(s.stats).toEqual({
    cpu: 12.345,
    fps: 59.94,
    renderSkipped: 3,
    renderTotal: 1000,
    encodingSkipped: 4,
    encodingTotal: 2000,
    dropped: 5,
    droppedTotal: 3000,
  });
  await c.disconnect();
});

test("two reads within a second get the same bitrate; a stop resets it (#513)", async () => {
  const c = control();
  await c.connect();
  obs.streaming = true;
  obs.bytes = 1_000_000;
  await c.state();
  obs.bytes += 750_000;
  clock += 2000;
  expect((await c.state()).stats?.bitrateKbps).toBe(3000);
  obs.bytes += 10;
  clock += 5;
  expect((await c.state()).stats?.bitrateKbps).toBe(3000);
  obs.streaming = false;
  expect((await c.state()).stats?.bitrateKbps).toBeUndefined();
  obs.streaming = true;
  expect((await c.state()).stats?.bitrateKbps).toBeUndefined();
  await c.disconnect();
});

test("scene switch", async () => {
  const c = control();
  await c.connect();
  await c.setScene("BRB");
  expect(obs.scene).toBe("BRB");
  expect((await c.state()).currentScene).toBe("BRB");
  await expect(c.setScene("Nope")).rejects.toThrow(/SetCurrentProgramScene: 600/);
  await c.disconnect();
});

test("not connected: status only, scene switch refused", async () => {
  obs.up = false;
  const c = control();
  await c.connect();
  const s = await c.state();
  expect(s.status).toBe("reconnecting");
  expect(s.scenes).toBeUndefined();
  await expect(c.setScene("BRB")).rejects.toThrow(/Not connected to OBS/);
  await c.disconnect();
});

test("reconnects with backoff after OBS drops, and after it comes back", async () => {
  const c = control();
  await c.connect();
  obs.up = false;
  FakeObs.sockets[0]?.drop();
  await tick();
  expect(c.status).toBe("reconnecting");
  expect(t.pending.size).toBe(1);
  t.runAll();
  await tick();
  await tick();
  expect(c.status).toBe("reconnecting"); // still down: retries again
  obs.up = true;
  t.runAll();
  await tick();
  await tick();
  expect(c.status).toBe("connected");
  expect((await c.state()).currentScene).toBe("Gameplay");
  await c.disconnect();
});

test("wrong password: error, no retry; reconnect() tries again", async () => {
  password = "nope";
  const c = control();
  await c.connect();
  const s = await c.state();
  expect(s.status).toBe("error");
  expect(s.detail?.code).toBe("source.wrongPassword");
  expect(JSON.stringify(s)).not.toContain("nope");
  expect(t.pending.size).toBe(0);
  password = PASSWORD;
  await c.reconnect();
  expect(c.status).toBe("connected");
  await c.disconnect();
});

test("marker while recording: timecode and a record chapter named after the note", async () => {
  const c = control();
  await c.connect();
  obs.recording = true;
  const m = await c.addMarker("great clip");
  expect(m).toMatchObject({
    at: clock,
    note: "great clip",
    timecode: "00:01:02.500",
    chapter: true,
  });
  expect(obs.chapters_made).toEqual([{ chapterName: "great clip" }]);
  expect((await c.state()).markers).toEqual([m]);
  await c.disconnect();
});

test("marker without chapters (old OBS or not Hybrid MP4), not recording, or offline", async () => {
  const c = control();
  await c.connect();
  obs.recording = true;
  obs.chapters = false;
  expect(await c.addMarker()).toMatchObject({ timecode: "00:01:02.500", chapter: false });
  obs.recording = false;
  const idle = await c.addMarker("idle");
  expect(idle).toMatchObject({ note: "idle", chapter: false });
  expect(idle.timecode).toBeUndefined();
  await c.disconnect();
  expect(await c.addMarker("offline")).toMatchObject({ note: "offline", chapter: false });
  expect((await c.state()).markers).toHaveLength(3);
});

test("routes: state, scene, marker, reconnect", async () => {
  const c = control();
  await c.connect();
  const app = obsRoutes(c);
  const send = (path: string, body?: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
  expect((await (await app.request("/")).json()).currentScene).toBe("Gameplay");
  expect((await send("/scene", { scene: "BRB" })).status).toBe(204);
  expect(obs.scene).toBe("BRB");
  expect((await send("/scene", { scene: "Nope" })).status).toBe(502);
  expect((await send("/scene", {})).status).toBe(400);
  const marker = await send("/markers", { note: "x" });
  expect(marker.status).toBe(201);
  expect((await marker.json()).note).toBe("x");
  expect((await send("/reconnect")).status).toBe(204);
  expect(c.status).toBe("connected");
  await c.disconnect();
  expect((await send("/scene", { scene: "BRB" })).status).toBe(409);
});
