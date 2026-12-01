// SPDX-License-Identifier: AGPL-3.0-only
import { pathToFileURL } from "node:url";
import { startApi } from "./api/index.ts";
import { createBus } from "./bus/index.ts";
import { SecretStore } from "./secrets/index.ts";

export async function main(port = Number(process.env.HYPEDESK_PORT ?? 4848)) {
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new RangeError(`Invalid port: ${port}`);
  const bus = createBus();
  const api = await startApi({ bus, secrets: new SecretStore(), port });
  console.log(`HypeDesk core on http://${api.address}:${api.port}`);
  return { bus, api };
}

// Entry point only when run directly, not when imported (tests, MCP, Tauri later).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
