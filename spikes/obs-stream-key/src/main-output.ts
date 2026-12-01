// SPDX-License-Identifier: AGPL-3.0-only
// Spike #12 — set the main output's stream server + key through obs-websocket, verify, then restore the original.
// Never prints a real key (mask()). Refuses to run while OBS is streaming.
import { connectObs, mask } from "./obs";

const obs = await connectObs(process.env.OBS_WS_URL ?? "ws://127.0.0.1:4455", process.env.OBS_WS_PASSWORD || undefined);
const v = await obs.request("GetVersion");
console.log(`OBS ${v.obsVersion} · obs-websocket ${v.obsWebSocketVersion} · rpc ${obs.negotiated.rpcVersion} · ${v.platformDescription}`);
for (const r of ["GetStreamServiceSettings", "SetStreamServiceSettings", "GetStreamStatus", "StartStream", "StopStream", "CallVendorRequest"])
  console.log(`  request ${r}: ${v.availableRequests.includes(r) ? "available" : "MISSING"}`);

const status = await obs.request("GetStreamStatus");
if (status.outputActive) {
  console.log("OBS is streaming right now: not touching the stream settings.");
  obs.close();
  process.exit(1);
}

const original = await obs.request("GetStreamServiceSettings");
const o = original.streamServiceSettings ?? {};
console.log(`original: type=${original.streamServiceType} service=${o.service ?? "-"} server=${o.server ?? "-"} key=${mask(o.key)} other keys=[${Object.keys(o).filter((k) => !["service", "server", "key"].includes(k)).join(", ")}]`);

// TikTok-shaped test values (RTMP server + per-session key). The server does not exist: nothing is streamed.
const testServer = "rtmp://127.0.0.1:1935/hypedesk-test/";
const testKey = `hd-test-${crypto.randomUUID()}`;
const t0 = performance.now();
await obs.request("SetStreamServiceSettings", { streamServiceType: "rtmp_custom", streamServiceSettings: { server: testServer, key: testKey, use_auth: false } });
const setMs = performance.now() - t0;
const after = await obs.request("GetStreamServiceSettings");
const applied = after.streamServiceType === "rtmp_custom" && after.streamServiceSettings?.server === testServer && after.streamServiceSettings?.key === testKey;
console.log(`set rtmp_custom in ${setMs.toFixed(0)} ms → read back ${applied ? "matches ✅" : "DIFFERS ❌"} (no OBS restart)`);

// Restore exactly what was there (same type + settings object).
await obs.request("SetStreamServiceSettings", { streamServiceType: original.streamServiceType, streamServiceSettings: o });
const restored = await obs.request("GetStreamServiceSettings");
const same = restored.streamServiceType === original.streamServiceType && JSON.stringify(restored.streamServiceSettings) === JSON.stringify(o);
console.log(`restored original → ${same ? "identical ✅" : "DIFFERS ❌ " + JSON.stringify({ type: restored.streamServiceType, server: restored.streamServiceSettings?.server })}`);
obs.close();
process.exit(applied && same ? 0 : 1);
