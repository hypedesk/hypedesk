// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { startApi } from "./api/index.ts";
import { createBus } from "./bus/index.ts";
import { openDb } from "./db/index.ts";
import { SecretStore } from "./secrets/index.ts";
import { logDetection } from "./sources/detect/index.ts";

export async function main(port = Number(process.env.HYPEDESK_PORT ?? 4848)) {
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new RangeError(`Invalid port: ${port}`);
  // ponytail: fixed ~/.hypedesk path; per-OS app-data dirs when packaging.
  const dbPath = process.env.HYPEDESK_DB ?? join(homedir(), ".hypedesk", "hypedesk.db");
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = await openDb(dbPath);
  const bus = createBus();
  const api = await startApi({ bus, secrets: new SecretStore(), port, db });
  console.log(`HypeDesk core on http://${api.address}:${api.port}`);
  void logDetection();
  return { bus, api, db };
}

// Entry point only when run directly, not when imported (tests, MCP, Tauri later).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
