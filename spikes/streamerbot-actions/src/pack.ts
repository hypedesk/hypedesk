// SPDX-License-Identifier: AGPL-3.0-only
// Spike #3 — builds a Streamer.bot import string from action/HypeDeskBridge.cs, without the Streamer.bot UI.
// Format learned from a real 1.0.7 export (action/HypeDeskBridge.sb): base64( "SBAE" + gzip( JSON ) ), and the
// Execute C# Code sub-action (type 99999) stores the C# source base64-encoded in `byteCode`.
// Usage: bun src/pack.ts [--check]   (--check: decode the real export and compare it with the generated one)
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";

const decode = (s: string) => JSON.parse(gunzipSync(Buffer.from(s.trim(), "base64").subarray(4)).toString("utf8"));
const encode = (obj: unknown) => Buffer.concat([Buffer.from("SBAE"), gzipSync(JSON.stringify(obj))]).toString("base64");

const source = readFileSync("action/HypeDeskBridge.cs", "utf8");
const pack = {
  meta: { name: "HypeDesk Bridge", author: "HypeDesk", version: "0.1.0", description: "Reply and moderation bridge for HypeDesk (DoAction).", autoRunAction: null, minimumVersion: null },
  data: {
    actions: [{
      // Fixed ids so re-importing overwrites the same action instead of duplicating it.
      id: "6879706e-6465-736b-0000-000000000001", queue: "00000000-0000-0000-0000-000000000000", enabled: true,
      excludeFromHistory: false, excludeFromPending: false, name: "HypeDesk Bridge", group: "HypeDesk",
      alwaysRun: false, randomAction: false, concurrent: false, triggers: [], collapsedGroups: [],
      subActions: [{
        name: null, description: null, references: ["..\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\mscorlib.dll"],
        byteCode: Buffer.from(source, "utf8").toString("base64"), precompile: false, delayStart: false,
        saveResultToVariable: false, saveToVariable: null, id: "6879706e-6465-736b-0000-000000000002",
        weight: 0, type: 99999, parentId: null, enabled: true, index: 0,
      }],
    }],
    queues: [], commands: [], websocketServers: [], websocketClients: [], timers: [],
  },
  version: 24, exportedFrom: "1.0.7", minimumVersion: "1.0.0-alpha.1",
};

const out = encode(pack);
writeFileSync("action/HypeDeskBridge.generated.sb", out + "\n");
console.log(`action/HypeDeskBridge.generated.sb · ${out.length} chars`);

if (process.argv.includes("--check")) {
  const real = decode(readFileSync("action/HypeDeskBridge.sb", "utf8"));
  const gen = decode(out);
  const realSrc = Buffer.from(real.data.actions[0].subActions[0].byteCode, "base64").toString("utf8").replace(/\r\n/g, "\n").trim();
  const genSrc = Buffer.from(gen.data.actions[0].subActions[0].byteCode, "base64").toString("utf8").replace(/\r\n/g, "\n").trim();
  const keys = (o: any) => JSON.stringify(Object.keys(o).sort());
  console.log("same C# source:", realSrc === genSrc);
  console.log("same top-level / action / sub-action keys:",
    keys(real) === keys(gen) && keys(real.data) === keys(gen.data),
    keys(real.data.actions[0]) === keys(gen.data.actions[0]),
    keys(real.data.actions[0].subActions[0]) === keys(gen.data.actions[0].subActions[0]));
}
