// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { startApi } from "./api/index.ts";
import { createBus } from "./bus/index.ts";
import { openDb, settings } from "./db/index.ts";
import { createGoLive } from "./golive/index.ts";
import { SecretStore } from "./secrets/index.ts";
import { logDetection } from "./sources/detect/index.ts";
import { createSourceStartup } from "./sources/startup.ts";

export async function main(port = Number(process.env.HYPEDESK_PORT ?? 4848)) {
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new RangeError(`Invalid port: ${port}`);
  // ponytail: fixed ~/.hypedesk path; per-OS app-data dirs when packaging.
  const dbPath = process.env.HYPEDESK_DB ?? join(homedir(), ".hypedesk", "hypedesk.db");
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = await openDb(dbPath);
  const bus = createBus();
  const secrets = new SecretStore();
  const sources = createSourceStartup({ bus, secrets, settings: settings(db) });
  const golive = await createGoLive({ settings: settings(db), secrets });
  const api = await startApi({ bus, secrets, port, db, startup: sources, golive: golive.routes });
  console.log(`HypeDesk core on http://${api.address}:${api.port}`);
  void logDetection();
  void sources.start(api.addSource).catch((e) => console.error("Starting sources failed:", e));
  const stop = async () => {
    golive.flow.close();
    await sources.stop();
    await api.close();
    await db.destroy();
  };
  return { bus, api, db, stop };
}

// Entry point only when run directly, not when imported (tests, MCP, Tauri later).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { stop } = await main();
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () => void stop().finally(() => process.exit(0)));
}
