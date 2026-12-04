// SPDX-License-Identifier: AGPL-3.0-only
// The "HypeDesk Bridge" Streamer.bot action pack (#191), built from HypeDeskBridge.cs (spike #3).
// Format learned from a real 1.0.7 export (test/fixtures/streamerbot/HypeDeskBridge.export.sb):
// base64("SBAE" + gzip(JSON)); the Execute C# Code sub-action (type 99999) stores the C# source
// base64-encoded in `byteCode`. https://docs.streamer.bot/guide/core/import-export
// `bun run bridge-pack` (apps/core) writes pack.generated.ts; the core serves that string.
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { BRIDGE_ACTION } from "../index.ts";

export const BRIDGE_SOURCE_PATH = fileURLToPath(new URL("./HypeDeskBridge.cs", import.meta.url));

const MAGIC = "SBAE";

// biome-ignore lint/suspicious/noExplicitAny: Streamer.bot export JSON is untyped
export const decodePack = (s: string): any =>
  JSON.parse(gunzipSync(Buffer.from(s.trim(), "base64").subarray(MAGIC.length)).toString("utf8"));

export const encodePack = (pack: unknown): string =>
  Buffer.concat([Buffer.from(MAGIC), gzipSync(JSON.stringify(pack))]).toString("base64");

export function buildPack(source: string) {
  return {
    meta: {
      name: BRIDGE_ACTION,
      author: "HypeDesk",
      version: "0.1.0",
      description: "Reply and moderation bridge for HypeDesk (DoAction).",
      autoRunAction: null,
      minimumVersion: null,
    },
    data: {
      actions: [
        {
          // Fixed ids, so re-importing overwrites the same action instead of duplicating it.
          id: "6879706e-6465-736b-0000-000000000001",
          queue: "00000000-0000-0000-0000-000000000000",
          enabled: true,
          excludeFromHistory: false,
          excludeFromPending: false,
          name: BRIDGE_ACTION,
          group: "HypeDesk",
          alwaysRun: false,
          randomAction: false,
          concurrent: false,
          triggers: [],
          collapsedGroups: [],
          subActions: [
            {
              name: null,
              description: null,
              references: ["..\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\mscorlib.dll"],
              byteCode: Buffer.from(source, "utf8").toString("base64"),
              precompile: false,
              delayStart: false,
              saveResultToVariable: false,
              saveToVariable: null,
              id: "6879706e-6465-736b-0000-000000000002",
              weight: 0,
              type: 99999,
              parentId: null,
              enabled: true,
              index: 0,
            },
          ],
        },
      ],
      queues: [],
      commands: [],
      websocketServers: [],
      websocketClients: [],
      timers: [],
    },
    version: 24,
    exportedFrom: "1.0.7",
    minimumVersion: "1.0.0-alpha.1",
  };
}
