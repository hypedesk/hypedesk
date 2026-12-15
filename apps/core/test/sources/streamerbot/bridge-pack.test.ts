// SPDX-License-Identifier: AGPL-3.0-only
// The HypeDesk Bridge action pack (#191, spike #3): generated from HypeDeskBridge.cs, checked against
// a real Streamer.bot 1.0.7 export of the same action (fixtures/streamerbot/HypeDeskBridge.export.sb).
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, test } from "vitest";
import { BRIDGE_PACK } from "../../../src/sources/streamerbot/bridge/pack.generated.ts";
import {
  BRIDGE_SOURCE_PATH,
  buildPack,
  encodePack,
} from "../../../src/sources/streamerbot/bridge/pack.ts";
import { BRIDGE_ACTION, BRIDGE_VERSION } from "../../../src/sources/streamerbot/index.ts";

// base64("SBAE" + gzip(JSON)), the inverse of encodePack.
// biome-ignore lint/suspicious/noExplicitAny: Streamer.bot export JSON is untyped
const decodePack = (s: string): any =>
  JSON.parse(gunzipSync(Buffer.from(s.trim(), "base64").subarray(4)).toString("utf8"));

const source = readFileSync(BRIDGE_SOURCE_PATH, "utf8");
const realExport = readFileSync(
  new URL("../../fixtures/streamerbot/HypeDeskBridge.export.sb", import.meta.url),
  "utf8",
);
// biome-ignore lint/suspicious/noExplicitAny: Streamer.bot export JSON is untyped
const csharp = (pack: any) =>
  Buffer.from(pack.data.actions[0].subActions[0].byteCode, "base64")
    .toString("utf8")
    .replace(/\r\n/g, "\n")
    .trim();
const keys = (o: object) => Object.keys(o).sort();

test("the import string is base64('SBAE' + gzip(JSON)) and round-trips", () => {
  const pack = buildPack(source);
  const encoded = encodePack(pack);
  expect(Buffer.from(encoded, "base64").subarray(0, 4).toString()).toBe("SBAE");
  expect(decodePack(encoded)).toEqual(pack);
});

test("the committed pack is up to date with HypeDeskBridge.cs (run `bun run bridge-pack`)", () => {
  expect(decodePack(BRIDGE_PACK)).toEqual(buildPack(source));
});

test("matches a real Streamer.bot export of the action (pack.ts --check)", () => {
  const real = decodePack(realExport);
  const gen = decodePack(BRIDGE_PACK);
  // The export is of pack 0.1.0; the C# has grown since (#60), so only the format is compared.
  expect(csharp(real)).toContain("public class CPHInline");
  expect(csharp(gen)).toContain("public class CPHInline");
  expect(keys(gen)).toEqual(keys(real));
  expect(keys(gen.data)).toEqual(keys(real.data));
  const [ra, ga] = [real.data.actions[0], gen.data.actions[0]];
  expect(keys(ga)).toEqual(keys(ra));
  expect(keys(ga.subActions[0])).toEqual(keys(ra.subActions[0]));
  expect(ga.subActions[0].type).toBe(ra.subActions[0].type);
  expect(ga.name).toBe(BRIDGE_ACTION);
  expect(ga.name).toBe(ra.name);
});

test("answers its version, matching the source's BRIDGE_VERSION (#60)", () => {
  const cs = csharp(decodePack(BRIDGE_PACK));
  expect(cs).toContain(`private const int Version = ${BRIDGE_VERSION};`);
  for (const op of ["twitch:setTitle", "twitch:setCategory", "kick:setTitle", "kick:setCategory"])
    expect(cs).toContain(`case "${op}":`);
});

test("has the Twitch poll and prediction ops, at version 3 (#61)", () => {
  const cs = csharp(decodePack(BRIDGE_PACK));
  expect(BRIDGE_VERSION).toBe(3);
  for (const op of [
    "pollCreate",
    "pollTerminate",
    "pollArchive",
    "predictionCreate",
    "predictionLock",
    "predictionResolve",
    "predictionCancel",
  ]) {
    expect(cs).toContain(`case "twitch:${op}":`);
    expect(cs).not.toContain(`case "kick:${op}":`);
  }
});

test("fixed ids, so re-importing overwrites the action instead of duplicating it", () => {
  const a = buildPack(source).data.actions[0];
  expect(a?.id).toBe("6879706e-6465-736b-0000-000000000001");
  expect(a?.subActions[0]?.id).toBe("6879706e-6465-736b-0000-000000000002");
});
