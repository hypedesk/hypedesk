// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { main } from "../src/index.ts";
import { createLogFile, LOG_NAME, teeConsole } from "../src/log.ts";
import { SecretStore } from "../src/secrets/index.ts";

const memory = new Map<string, string>();
const secrets = new SecretStore({
  get: async (n) => memory.get(n) ?? null,
  set: async (n, v) => void memory.set(n, v),
  delete: async (n) => memory.delete(n),
});
// No sources: the default startup would probe the real local apps.
const start = (onShutdown?: () => void) =>
  main({ port: 0, dbPath: ":memory:", secrets, factories: {}, onShutdown });

test("main() starts the core and stops cleanly", async () => {
  const core = await start();
  try {
    const res = await fetch(`http://127.0.0.1:${core.api.port}/api/config`);
    expect(res.status).toBe(200);
  } finally {
    await core.stop();
  }
});

test("POST /api/shutdown reaches main()'s onShutdown", async () => {
  const onShutdown = vi.fn();
  const core = await start(onShutdown);
  try {
    const res = await fetch(`http://127.0.0.1:${core.api.port}/api/shutdown`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-hypedesk": "1" },
    });
    expect(res.status).toBe(202);
    await vi.waitFor(() => expect(onShutdown).toHaveBeenCalledOnce());
  } finally {
    await core.stop();
  }
});

test("no secret reaches the log file", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hypedesk-log-"));
  const original = { ...console };
  const secret = "sk_live_DO-NOT-LOG-1234567890";
  try {
    teeConsole(createLogFile(dir));
    const core = await start();
    const base = `http://127.0.0.1:${core.api.port}`;
    for (const name of ["streamerbot.password", "obs.password"]) {
      const res = await fetch(`${base}/api/secrets/${name}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ value: secret }),
      });
      expect(res.status).toBe(204);
    }
    await core.stop();
    const log = readFileSync(join(dir, LOG_NAME), "utf8");
    expect(log).toContain("HypeDesk core on");
    expect(log).not.toContain(secret);
  } finally {
    Object.assign(console, original);
    rmSync(dir, { recursive: true, force: true });
  }
});
