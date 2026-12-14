// SPDX-License-Identifier: AGPL-3.0-only
// Covers the HTTP route only; the probes themselves are tested in test/sources/detect.test.ts.
import { expect, test } from "vitest";
import { startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";
import type { DetectionResult } from "../../src/sources/detect/index.ts";

test("GET /api/detect runs a fresh probe and returns its result", async () => {
  const result: DetectionResult = {
    streamerbot: { status: "auth_required", url: "ws://127.0.0.1:8080/" },
    tikfinity: { status: "not_found", url: "ws://127.0.0.1:21213/" },
  };
  let calls = 0;
  const api = await startApi({
    bus: createBus(),
    secrets: new SecretStore({
      get: async () => null,
      set: async () => {},
      delete: async () => true,
    }),
    port: 0,
    detect: async () => {
      calls++;
      return result;
    },
  });
  try {
    const res = await fetch(`http://127.0.0.1:${api.port}/api/detect`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(result);
    await fetch(`http://127.0.0.1:${api.port}/api/detect`);
    expect(calls).toBe(2);
  } finally {
    await api.close();
  }
});
