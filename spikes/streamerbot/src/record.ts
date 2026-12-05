// SPDX-License-Identifier: AGPL-3.0-only
// Spike #2 — records every Streamer.bot event as raw JSON lines (recordings/ is gitignored: it holds personal data).
// Prints one line per event with delivery lag: now − envelope timeStamp, and now − platform timestamp when the payload has one.
import { StreamerbotClient } from "@streamerbot/client";
import { appendFileSync, mkdirSync } from "node:fs";

mkdirSync("recordings", { recursive: true });
const file = `recordings/${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.jsonl`;
const NOISE = new Set(["Misc.GlobalVariableUpdated", "Misc.UserGlobalVariableUpdated", "Twitch.PresentViewers", "Kick.PresentViewers", "YouTube.PresentViewers"]);
const PLATFORM_TS = ["createdAt", "publishedAt", "created_at", "sentAt", "timestamp"];

function platformTs(data: Record<string, any>): number | undefined {
  for (const k of PLATFORM_TS) {
    const v = data?.[k] ?? data?.message?.[k];
    const t = typeof v === "number" ? v : Date.parse(v);
    if (v && !Number.isNaN(t)) return t;
  }
}

// Don't subscribe to "*": that includes Inputs.* (global mouse/keyboard hooks) and other non-streaming noise.
const SOURCES = /^(twitch|kick|youtube|streamlabs|streamelements|kofi|ko-fi|tipeeestream|misc)$/i;
const counts = new Map<string, number>();
const client = new StreamerbotClient({
  host: "127.0.0.1",
  port: 8080,
  // WebSocket auth is on since spike #3: run with `bun --env-file=../../.env` so STREAMERBOT_PASSWORD is set.
  password: process.env.STREAMERBOT_PASSWORD,
  immediate: false,
  logLevel: "none",
  onConnect: async () => {
    const all = ((await client.getEvents()) as any).events as Record<string, string[]>;
    const wanted = Object.fromEntries(Object.entries(all).filter(([src]) => SOURCES.test(src)));
    await client.subscribe(wanted as never);
    console.log(`connected · subscribed to ${Object.keys(wanted).join(", ")} · writing ${file} · Ctrl+C to stop`);
  },
  onDisconnect: () => console.log("disconnected (auto-reconnect on)"),
  onData: (msg: any) => onEvent(msg),
});
await client.connect();

// Not client.on("*"): on() auto-subscribes the client to every event its listeners name, so "*" re-adds Inputs.*.
function onEvent(msg: any) {
  if (!msg?.event) return;
  const now = Date.now();
  const key = `${msg.event?.source}.${msg.event?.type}`;
  appendFileSync(file, JSON.stringify({ receivedAt: now, ...msg }) + "\n");
  counts.set(key, (counts.get(key) ?? 0) + 1);
  if (NOISE.has(key)) return;
  const env = Date.parse(msg.timeStamp);
  const plat = platformTs(msg.data);
  const d = msg.data ?? {};
  const who = d.user?.name ?? d.user?.login ?? d.userName ?? d.displayName ?? d.user_name ?? "";
  const text = (d.text ?? d.message?.message ?? d.message ?? "").toString().slice(0, 60);
  console.log(
    `${new Date(now).toISOString().slice(11, 23)}  ${key.padEnd(30)} sb→us ${String(now - env).padStart(5)} ms` +
      (plat ? ` · platform→us ${String(now - plat).padStart(6)} ms` : "") +
      (d.isTest || d.meta?.isTest ? " · TEST" : "") +
      `  ${who}${text ? `: ${text}` : ""}`,
  );
}

process.on("SIGINT", () => {
  console.log("\nevent counts:");
  for (const [k, n] of [...counts].sort()) console.log(`  ${k.padEnd(36)} ${n}`);
  process.exit(0);
});
