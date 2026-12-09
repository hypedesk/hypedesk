// SPDX-License-Identifier: AGPL-3.0-only
// Health and shutdown (#244): what a second start, the desktop app and every client use.
import { request } from "node:http";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import pkg from "../../package.json" with { type: "json" };
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";

// The core binds 127.0.0.1, so every real peer is loopback: a fake peer address tests the check
// that protects shutdown once LAN exposure lands.
const peer = vi.hoisted(() => ({ address: undefined as string | undefined }));
vi.mock("@hono/node-server/conninfo", async (load) => {
  const real = await load<typeof import("@hono/node-server/conninfo")>();
  return {
    getConnInfo: (c: Parameters<typeof real.getConnInfo>[0]) => {
      const info = real.getConnInfo(c);
      return peer.address ? { remote: { ...info.remote, address: peer.address } } : info;
    },
  };
});

const memory = new Map<string, string>();
const secrets = new SecretStore({
  get: async (n) => memory.get(n) ?? null,
  set: async (n, v) => void memory.set(n, v),
  delete: async (n) => memory.delete(n),
});

let api: ApiServer;
let base: string;
const shutdown = vi.fn();

beforeEach(async () => {
  shutdown.mockClear();
  peer.address = undefined;
  api = await startApi({ bus: createBus(), secrets, port: 0, shutdown });
  base = `http://127.0.0.1:${api.port}`;
});
afterEach(() => api.close());

const post = (headers: Record<string, string>) =>
  fetch(`${base}/api/shutdown`, { method: "POST", headers });
const JSON_ = { "content-type": "application/json" };

describe("GET /api/health", () => {
  test("identifies HypeDesk with its version, pid and start time", async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      app: "hypedesk",
      version: pkg.version,
      pid: process.pid,
      startedAt: expect.any(String),
    });
    expect(Number.isNaN(Date.parse(body.startedAt))).toBe(false);
  });
});

describe("POST /api/shutdown", () => {
  test("answers, then stops the core", async () => {
    const res = await post({ ...JSON_, "x-hypedesk": "1" });
    expect(res.status).toBe(202);
    await vi.waitFor(() => expect(shutdown).toHaveBeenCalledOnce());
  });

  test("rejects a request without the X-HypeDesk header (CSRF)", async () => {
    expect((await post(JSON_)).status).toBe(403);
    expect((await post({ ...JSON_, "x-hypedesk": "0" })).status).toBe(403);
    // A cross-site form can't set content-type: application/json either.
    expect((await post({ "content-type": "text/plain", "x-hypedesk": "1" })).status).toBe(415);
    expect(shutdown).not.toHaveBeenCalled();
  });

  test("rejects a cross-site Origin", async () => {
    const res = await post({ ...JSON_, "x-hypedesk": "1", origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(shutdown).not.toHaveBeenCalled();
  });

  test("rejects a non-loopback host", async () => {
    const status = await new Promise<number | undefined>((resolve, reject) => {
      request(
        `${base}/api/shutdown`,
        {
          method: "POST",
          headers: { ...JSON_, "x-hypedesk": "1", host: `192.168.1.20:${api.port}` },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      )
        .on("error", reject)
        .end();
    });
    expect(status).toBe(403);
    expect(shutdown).not.toHaveBeenCalled();
  });

  test("rejects a non-loopback peer, and accepts IPv6 / mapped loopback", async () => {
    const headers = { ...JSON_, "x-hypedesk": "1" };
    for (const address of ["192.168.1.20", "::ffff:192.168.1.20", "fe80::1", "128.0.0.1"]) {
      peer.address = address;
      expect((await post(headers)).status, address).toBe(403);
    }
    expect(shutdown).not.toHaveBeenCalled();
    for (const address of ["::1", "::ffff:127.0.0.1"]) {
      peer.address = address;
      expect((await post(headers)).status, address).toBe(202);
    }
  });

  test("is not served when the core has no way to stop", async () => {
    const other = await startApi({ bus: createBus(), secrets, port: 0 });
    try {
      const res = await fetch(`http://127.0.0.1:${other.port}/api/shutdown`, {
        method: "POST",
        headers: { ...JSON_, "x-hypedesk": "1" },
      });
      expect(res.status).toBe(404);
    } finally {
      await other.close();
    }
  });
});
