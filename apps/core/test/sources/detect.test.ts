// SPDX-License-Identifier: AGPL-3.0-only
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import { afterEach, describe, expect, test } from "vitest";
import { detectSources, probeStreamerbot, probeTikfinity } from "../../src/sources/detect/index.ts";

const servers: Server[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});

/** A WebSocket server on a free loopback port that sends `frames` to every client on open. */
async function fakeWs(frames: unknown[]): Promise<string> {
  const app = new Hono();
  const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });
  app.get(
    "/",
    upgradeWebSocket(() => ({
      onOpen: (_e, ws) => {
        for (const f of frames) ws.send(typeof f === "string" ? f : JSON.stringify(f));
      },
    })),
  );
  const server = await new Promise<Server>((resolve) => {
    const s = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, () =>
      resolve(s as Server),
    );
  });
  injectWebSocket(server);
  servers.push(server);
  return `ws://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

/** An unrelated plain HTTP service on the port. */
async function fakeHttp(): Promise<string> {
  const server = createServer((_req, res) => res.end("<html>not streamer.bot</html>"));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return `ws://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

/** A loopback port with nothing listening. */
async function closedPort(): Promise<string> {
  const server = createServer();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  await new Promise((r) => server.close(r));
  return `ws://127.0.0.1:${port}/`;
}

const HELLO = {
  request: "Hello",
  info: { instanceId: "x", name: "Streamer.bot", os: "windows", version: "1.0.7" },
  timestamp: "2026-12-03T00:00:00Z",
  session: "s",
};
const AUTH = { salt: "c2FsdC1zZWNyZXQ=", challenge: "Y2hhbGxlbmdlLXNlY3JldA==" };
const STATE = {
  event: "state_update",
  state: { actions_toggle_state: 1, sounds_toggle_state: 1, tts_toggle_state: 0 },
};
const CONFIG = { event: "config", data: { events: [] } };
const TIMEOUT = 150;
const T = { timeoutMs: TIMEOUT };

describe("probeStreamerbot", () => {
  test("detected from its Hello frame", async () => {
    const url = await fakeWs([HELLO]);
    expect(await probeStreamerbot(url, T)).toEqual({ status: "detected", url });
  });

  test("auth_required when Hello carries authentication, without leaking salt or challenge", async () => {
    const url = await fakeWs([{ ...HELLO, authentication: AUTH }]);
    const result = await probeStreamerbot(url, T);
    expect(result).toEqual({ status: "auth_required", url });
    expect(JSON.stringify(result)).not.toMatch(/c2FsdC|Y2hhbG/);
  });

  test.each([
    ["foreign HTTP service", fakeHttp],
    ["foreign WebSocket", () => fakeWs([{ hello: "world" }, "not json"])],
    ["TikFinity on the port", () => fakeWs([STATE])],
    ["Hello without info", () => fakeWs([{ request: "Hello" }])],
    ["silent WebSocket", () => fakeWs([])],
    ["nothing listening", closedPort],
  ])("not_found for %s", async (_name, make) => {
    const url = await make();
    expect(await probeStreamerbot(url, T)).toEqual({ status: "not_found", url });
  });
});

describe("probeTikfinity", () => {
  test.each([
    ["state_update", [STATE, CONFIG]],
    ["config", [CONFIG]],
  ])("detected from its %s frame", async (_name, frames) => {
    const url = await fakeWs(frames);
    expect(await probeTikfinity(url, T)).toEqual({ status: "detected", url });
  });

  test.each([
    ["foreign HTTP service", fakeHttp],
    ["foreign WebSocket", () => fakeWs([{ event: "chat", data: {} }])],
    ["Streamer.bot on the port", () => fakeWs([HELLO])],
    ["silent WebSocket", () => fakeWs([])],
    ["nothing listening", closedPort],
  ])("not_found for %s", async (_name, make) => {
    const url = await make();
    expect(await probeTikfinity(url, T)).toEqual({ status: "not_found", url });
  });
});

describe("detectSources", () => {
  test("refuses non-loopback URLs", async () => {
    await expect(probeStreamerbot("ws://192.168.1.10:8080/", T)).rejects.toThrow(/loopback/);
    await expect(probeTikfinity("ws://example.com:21213/", T)).rejects.toThrow(/loopback/);
  });

  test("probes both in parallel within one timeout", async () => {
    const streamerbot = await fakeWs([]);
    const tikfinity = await fakeWs([]);
    const start = performance.now();
    // A longer timeout here keeps the margin wide: one after the other, the two silent probes
    // would take at least 2 x timeoutMs; in parallel, about 1 x.
    const timeoutMs = 2 * TIMEOUT;
    const result = await detectSources({ streamerbot, tikfinity, timeoutMs });
    expect(performance.now() - start).toBeLessThan(2 * timeoutMs);
    expect(result).toEqual({
      streamerbot: { status: "not_found", url: streamerbot },
      tikfinity: { status: "not_found", url: tikfinity },
    });
  });

  test("defaults to the documented loopback ports", async () => {
    const result = await detectSources({ timeoutMs: 1 });
    expect(result.streamerbot.url).toBe("ws://127.0.0.1:8080/");
    expect(result.tikfinity.url).toBe("ws://127.0.0.1:21213/");
  });
});
