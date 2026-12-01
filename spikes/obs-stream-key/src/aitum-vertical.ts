// SPDX-License-Identifier: AGPL-3.0-only
// Spike #13 — update the TikTok output of Aitum Vertical through obs-websocket vendor requests, then restore it.
// Vendor "aitum-vertical-canvas" (source: https://github.com/Aitum/obs-vertical-canvas, vertical-canvas.cpp,
// obs_module_post_load): update_stream_server / update_stream_key take {stream_server|stream_key, width?, height?, index?}.
// There is no read request, so the original values come from the plugin's config.json (written on OBS exit / settings OK).
// Usage: bun src/aitum-vertical.ts [secondsToInspect=90]. Never prints a key unmasked; refuses while the vertical canvas streams.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { connectObs, mask } from "./obs";

const VENDOR = "aitum-vertical-canvas";
const wait = Number(process.argv[2] ?? 90);
const cfgPath = join(process.env.APPDATA ?? "", "obs-studio", "plugin_config", "vertical-canvas", "config.json");
const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
const canvas = cfg.canvas?.[0];
const index = (canvas?.stream_outputs ?? []).findIndex((o: any) => /tiktok/i.test(o.name ?? ""));
if (index < 0) throw new Error("no stream output named TikTok in the Aitum Vertical config");
const orig = canvas.stream_outputs[index];
const sel = { width: canvas.width, height: canvas.height, index };
console.log(`canvas ${canvas.width}x${canvas.height} · output #${index} "${orig.name}" · server=${orig.stream_server} key=${mask(orig.stream_key)} (from config.json)`);

const obs = await connectObs(process.env.OBS_WS_URL ?? "ws://127.0.0.1:4455", process.env.OBS_WS_PASSWORD || undefined);
const vendor = (requestType: string, requestData: Record<string, unknown> = {}) =>
  obs.request("CallVendorRequest", { vendorName: VENDOR, requestType, requestData }).then((r: any) => r.responseData);

console.log("version:", JSON.stringify(await vendor("version")));
const status = await vendor("status");
console.log("status:", JSON.stringify(status));
if (status.streaming) { console.log("Aitum Vertical is streaming: not touching it."); obs.close(); process.exit(1); }

const testServer = "rtmps://push-rtmp-hypedesk-test.invalid:443/game";
const testKey = `stream-hypedesk-test-${crypto.randomUUID()}`;
const t0 = performance.now();
const r1 = await vendor("update_stream_server", { ...sel, stream_server: testServer });
const r2 = await vendor("update_stream_key", { ...sel, stream_key: testKey });
console.log(`set test server/key in ${(performance.now() - t0).toFixed(0)} ms → ${JSON.stringify(r1)} ${JSON.stringify(r2)}`);
const bad = await vendor("update_stream_key", { ...sel, stream_key: "" });
const wrongCanvas = await vendor("update_stream_key", { width: 1, height: 1, index, stream_key: "x" });
console.log(`error cases: empty key → ${JSON.stringify(bad)} · wrong canvas → ${JSON.stringify(wrongCanvas)}`);

console.log(`\n>>> Open Aitum Vertical settings now: the TikTok output should show server ${testServer} and a key starting "stre". Restoring in ${wait}s…`);
await new Promise((r) => setTimeout(r, wait * 1000));
// If the settings dialog was confirmed with OK meanwhile, the test values were saved to disk; restoring + a later save fixes it.
const r3 = await vendor("update_stream_server", { ...sel, stream_server: orig.stream_server });
const r4 = await vendor("update_stream_key", { ...sel, stream_key: orig.stream_key });
console.log(`restored original server/key → ${JSON.stringify(r3)} ${JSON.stringify(r4)}`);
obs.close();
process.exit(0);
