// SPDX-License-Identifier: AGPL-3.0-only
// Spike #4 — records every message from TikFinity Desktop's local WebSocket (ws://127.0.0.1:21213, no auth).
// recordings/ is gitignored: it holds personal data. Only node:* + the WHATWG WebSocket global are used.
import { appendFileSync, mkdirSync } from "node:fs";

const URL = process.env.TIKFINITY_URL ?? "ws://127.0.0.1:21213/";
mkdirSync("recordings", { recursive: true });
const file = `recordings/${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.jsonl`;
const counts = new Map<string, number>();

function connect() {
  const ws = new WebSocket(URL);
  ws.onopen = () => console.log(`connected to ${URL} · writing ${file}`);
  ws.onmessage = (e) => {
    const now = Date.now();
    const raw = String(e.data);
    appendFileSync(file, JSON.stringify({ receivedAt: now, raw }) + "\n");
    let msg: any;
    try { msg = JSON.parse(raw); } catch { console.log(`non-JSON: ${raw.slice(0, 120)}`); return; }
    const key = msg.event ?? msg.type ?? "?";
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const d = msg.data ?? {};
    const who = d.uniqueId ?? d.user?.uniqueId ?? d.nickname ?? "";
    const what = d.comment ?? d.giftName ?? (d.likeCount ? `+${d.likeCount} likes` : "") ?? "";
    const ts = Number(d.createTime ?? d.timestamp ?? d.common?.createTime);
    console.log(`${new Date(now).toISOString().slice(11, 23)}  ${String(key).padEnd(16)} ${who} ${what}${ts ? ` · platform→us ${now - ts} ms` : ""}  ${raw.length} B`);
  };
  ws.onclose = () => { console.log("closed; retrying in 2 s"); setTimeout(connect, 2000); };
  ws.onerror = () => {};
}
connect();
process.on("SIGINT", () => {
  console.log("\ncounts:", Object.fromEntries(counts));
  process.exit(0);
});
