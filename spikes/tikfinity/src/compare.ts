// SPDX-License-Identifier: AGPL-3.0-only
// Spike #94 — compare TikFinity and the direct connector recorded side by side on the same LIVE.
// Usage: bun src/compare.ts <tikfinity.jsonl> <direct-….jsonl>   (both in recordings/, gitignored)
// Events are matched by TikTok's msgId: coverage per event type, and arrival lag (our clock) of one vs the other.
// Prints counts and timings only: no names, ids or chat text.
import { readFileSync } from "node:fs";

const [tfFile, directFile] = process.argv.slice(2);
if (!tfFile || !directFile) throw new Error("usage: bun src/compare.ts <tikfinity.jsonl> <direct-….jsonl>");
const read = (f: string) => readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));

type Seen = { event: string; at: number; created?: number };
const tf = new Map<string, Seen>();
const direct = new Map<string, Seen>();
const count = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
const tfCounts = new Map<string, number>();
const directCounts = new Map<string, number>();

for (const { receivedAt, raw } of read(tfFile)) {
  const m = JSON.parse(raw);
  count(tfCounts, m.event);
  const id = m.data?.msgId;
  if (id) tf.set(String(id), { event: m.event, at: receivedAt, created: Number(m.data?.createTime) || undefined });
}
for (const { receivedAt, event, data } of read(directFile)) {
  count(directCounts, event);
  const id = data?.common?.msgId ?? data?.msgId;
  if (id) direct.set(String(id), { event, at: receivedAt, created: Number(data?.common?.createTime) || undefined });
}

const stats = (xs: number[]) => {
  if (!xs.length) return "-";
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))]!;
  return `n=${s.length} min=${s[0]} p50=${q(0.5)} p90=${q(0.9)} max=${s.at(-1)} ms`;
};

console.log("Event counts (TikFinity / direct):");
for (const e of [...new Set([...tfCounts.keys(), ...directCounts.keys()])].sort())
  console.log(`  ${e.padEnd(18)} ${String(tfCounts.get(e) ?? 0).padStart(4)} / ${String(directCounts.get(e) ?? 0).padStart(4)}`);

const byType = new Map<string, { both: number; onlyTf: number; onlyDirect: number; diff: number[] }>();
const row = (e: string) => byType.get(e) ?? (byType.set(e, { both: 0, onlyTf: 0, onlyDirect: 0, diff: [] }), byType.get(e)!);
for (const [id, a] of tf) {
  const b = direct.get(id);
  if (b) {
    row(a.event).both++;
    row(a.event).diff.push(a.at - b.at);
  } else row(a.event).onlyTf++;
}
for (const [id, b] of direct) if (!tf.has(id)) row(b.event).onlyDirect++;

console.log("\nMatched by msgId (both / only TikFinity / only direct) · TikFinity minus direct arrival:");
for (const [e, r] of [...byType].sort())
  console.log(`  ${e.padEnd(18)} ${r.both} / ${r.onlyTf} / ${r.onlyDirect}   ${stats(r.diff)}`);
console.log(`\nAll matched: ${stats([...byType.values()].flatMap((r) => r.diff))}  (negative = TikFinity first)`);

// Platform → us lag from TikTok's createTime (ms) where present. Clock skew between TikTok and this PC is included.
const lag = (m: Map<string, Seen>) => [...m.values()].filter((s) => s.created && s.created > 1e12).map((s) => s.at - s.created!);
console.log(`\nTikTok createTime → received:\n  TikFinity ${stats(lag(tf))}\n  direct    ${stats(lag(direct))}`);
