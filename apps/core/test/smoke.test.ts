// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { main } from "../src/index.ts";
import { SecretStore } from "../src/secrets/index.ts";

test("main() starts the core and stops cleanly", async () => {
  const memory = new Map<string, string>();
  const core = await main({
    port: 0,
    dbPath: ":memory:",
    secrets: new SecretStore({
      get: async (n) => memory.get(n) ?? null,
      set: async (n, v) => void memory.set(n, v),
      delete: async (n) => memory.delete(n),
    }),
    // No sources: the default startup would probe the real local apps.
    factories: {},
  });
  try {
    const res = await fetch(`http://127.0.0.1:${core.api.port}/api/config`);
    expect(res.status).toBe(200);
  } finally {
    await core.stop();
  }
});
