// SPDX-License-Identifier: AGPL-3.0-only
// Spike #5 — Kick chat via our own Pusher client vs Streamer.bot, side by side, matched by message id.
// Usage: bun src/compare.ts <kick-slug> [seconds] [--send N] [--drop]
//   --send N  sends N "[HypeDesk test] kick latency i/N" messages through Streamer.bot SendMessage (1 every 2 s)
//   --drop    closes the Pusher socket once mid-run to observe reconnect
// Needs Streamer.bot WebSocket on 127.0.0.1:8080; STREAMERBOT_PASSWORD in .env for --send.
import { StreamerbotClient } from "@streamerbot/client";
import { appendFileSync, mkdirSync } from "node:fs";
import { connect, resolveChannel, resolvePusherApp } from "./kick-pusher";

const args = process.argv.slice(2);
const slug = args[0];
const seconds = Number(args[1] ?? 120);
const sendN = args.includes("--send") ? Number(args[args.indexOf("--send") + 1]) : 0;
if (!slug) throw new Error("usage: bun src/compare.ts <kick-slug> [seconds] [--send N] [--drop]");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
mkdirSync("recordings", { recursive: true });
const file = `recordings/${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.jsonl`;
const log = (o: unknown) => appendFileSync(file, JSON.stringify(o) + "\n");

const seen = new Map<string, { pusher?: number; sb?: number; created?: number; text?: string }>();
const row = (id: string) => seen.get(id) ?? (seen.set(id, {}), seen.get(id)!);
const eventNames = new Map<string, number>();

const t0 = Date.now();
const app = await resolvePusherApp();
const ch = await resolveChannel(slug);
console.log(`pusher key from ${app.from} · channelId=${ch.channelId} chatroomId=${ch.chatroomId} (lookup ${Date.now() - t0} ms)`);

const pusher = connect({
  key: app.key, cluster: app.cluster,
  // Subscribe broadly to learn which channels carry what.
  channels: [`chatrooms.${ch.chatroomId}.v2`, `chatroom_${ch.chatroomId}`, `channel.${ch.channelId}`, `channel_${ch.channelId}`],
  onStatus: (s) => console.log(`[pusher] ${s}`),
  onEvent: (channel, event, data, at) => {
    eventNames.set(`${channel} ${event}`, (eventNames.get(`${channel} ${event}`) ?? 0) + 1);
    log({ src: "pusher", at, channel, event, data });
    if (event === "App\\Events\\ChatMessageEvent") {
      const r = row(data.id);
      r.pusher = at; r.created = Date.parse(data.created_at); r.text = data.content;
    } else console.log(`[pusher] ${channel} ${event} ${JSON.stringify(data).slice(0, 140)}`);
  },
});

const sb = new StreamerbotClient({
  host: "127.0.0.1", port: 8080, password: process.env.STREAMERBOT_PASSWORD || undefined, immediate: false, logLevel: "none",
  subscribe: { Kick: ["ChatMessage"] } as never,
  onData: (m: any) => {
    if (m?.event?.source !== "Kick" || m.event.type !== "ChatMessage") return;
    const at = Date.now();
    log({ src: "streamerbot", at, data: m.data });
    const r = row(m.data.messageId);
    r.sb = at; r.text ??= m.data.text;
  },
});
await sb.connect(3000);
for (let i = 0; !sb.ready && i < 100; i++) await sleep(20);
console.log(`[streamerbot] ready · recording ${seconds}s → ${file}`);

if (args.includes("--drop")) setTimeout(() => { console.log("[test] dropping the Pusher socket"); pusher.kill(); }, Math.min(20000, seconds * 400));
if (sendN) {
  (async () => {
    await sleep(3000);
    for (let i = 1; i <= sendN; i++) {
      await sb.sendMessage("kick", `[HypeDesk test] kick latency ${i}/${sendN}`, { bot: false, internal: false });
      await sleep(2000);
    }
  })();
}

await sleep(seconds * 1000);
pusher.close();
await sb.disconnect();

// --- Report -------------------------------------------------------------------------------------
const both = [...seen.values()].filter((r) => r.pusher && r.sb);
const onlyP = [...seen.values()].filter((r) => r.pusher && !r.sb).length;
const onlyS = [...seen.values()].filter((r) => !r.pusher && r.sb).length;
const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const fmt = (xs: number[]) => xs.length ? `median ${pct(xs, 50)} ms · p95 ${pct(xs, 95)} ms · min ${Math.min(...xs)} · max ${Math.max(...xs)}` : "n/a";
const sbMinusPusher = both.map((r) => r.sb! - r.pusher!);
const createdToPusher = both.filter((r) => r.created).map((r) => r.pusher! - r.created!);
console.log(`\nmatched ${both.length} · only pusher ${onlyP} · only streamer.bot ${onlyS}`);
console.log(`streamer.bot − pusher arrival: ${fmt(sbMinusPusher)}  (positive = Pusher first)`);
console.log(`kick created_at → pusher: ${fmt(createdToPusher)}  (includes PC clock skew)`);
console.log(`pusher first in ${sbMinusPusher.filter((d) => d > 0).length}/${both.length}`);
console.log("pusher events seen:", Object.fromEntries(eventNames));
process.exit(0);
