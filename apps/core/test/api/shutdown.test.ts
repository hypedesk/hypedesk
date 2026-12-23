// SPDX-License-Identifier: AGPL-3.0-only
import { connect } from "node:net";
import { expect, test, vi } from "vitest";
import { startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";
import { closeClients } from "../../src/ws-close.ts";

const none = { get: async () => null, set: async () => {}, delete: async () => false };

test("close() finishes although a WebSocket client never answers the close frame (#518)", async () => {
  const api = await startApi({ bus: createBus(), secrets: new SecretStore(none), port: 0 });
  // A raw socket: it upgrades, then never reads or answers anything.
  const raw = connect(api.port, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    raw.once("error", reject);
    raw.once("data", () => resolve());
    raw.write(
      "GET /api/ws HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n" +
        "Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n",
    );
  });
  // Resolving at all is the check: a hung close() fails the test by its timeout.
  await api.close();
  raw.destroy();
});

test("closeClients sends 1001, then terminates a client that stays open", () => {
  vi.useFakeTimers();
  const calls: string[] = [];
  const ws = {
    close: (c?: number) => calls.push(`close ${c}`),
    terminate: () => calls.push("terminate"),
  };
  closeClients({ clients: new Set([ws]) }, 5);
  expect(calls).toEqual(["close 1001"]);
  vi.advanceTimersByTime(5);
  expect(calls).toEqual(["close 1001", "terminate"]);
  vi.useRealTimers();
});
