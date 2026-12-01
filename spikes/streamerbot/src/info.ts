// SPDX-License-Identifier: AGPL-3.0-only
// Spike #2 — prints what the local Streamer.bot exposes: info, connected platforms, event catalog.
import { StreamerbotClient } from "@streamerbot/client";

const client = new StreamerbotClient({ host: "127.0.0.1", port: 8080, autoReconnect: false, immediate: false, logLevel: "none" });
await client.connect(3000);
const info = await client.getInfo();
const b = await client.getBroadcaster();
const ev = await client.getEvents();
console.log("info:", JSON.stringify(info.info));
console.log("connected:", JSON.stringify((b as any).connected), "disconnected:", JSON.stringify((b as any).disconnected));
for (const [p, d] of Object.entries((b as any).platforms ?? {})) {
  const o = d as Record<string, unknown>;
  console.log(`  ${p}:`, Object.keys(o).filter((k) => /login|user$|userid|name/i.test(k)).map((k) => `${k}=${o[k] ? "<set>" : "<empty>"}`).join(" "));
}
const events = (ev as any).events as Record<string, string[]>;
for (const [src, names] of Object.entries(events)) if (/twitch|kick|youtube|streamlabs|streamelements|ko-?fi|misc/i.test(src)) console.log(`events.${src} (${names.length}):`, names.join(", "));
await client.disconnect();
