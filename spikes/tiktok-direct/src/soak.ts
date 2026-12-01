// SPDX-License-Identifier: AGPL-3.0-only
// UNOFFICIAL: TikTok has no public LIVE API. tiktok-live-connector signs through Euler Stream.
// https://github.com/zerodytrash/TikTok-Live-Connector · https://www.eulerstream.com
// Spike #6 — soak test: stay connected to a public live for N minutes with our own reconnect loop, force one drop,
// count events per minute, measure platform→us lag, and check how much the initial replay duplicates after reconnect.
// Usage: bun src/soak.ts <uniqueId> [minutes=10]   (EULER_API_KEY in .env is optional)
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from "tiktok-live-connector";

const user = process.argv[2];
const minutes = Number(process.argv[3] ?? 10);
if (!user) throw new Error("usage: bun src/soak.ts <uniqueId> [minutes]");
const key = process.env.EULER_API_KEY || undefined;

const startedAt = Date.now();
const seenIds = new Set<string>();
let dupes = 0, stale = 0, connects = 0, drops = 0, signCalls = 0;
const perMin = new Map<number, Record<string, number>>();
const lags: number[] = [];
const errors: string[] = [];
let conn: TikTokLiveConnection | undefined;
let connectedAt = 0;
let stopping = false;

function track(ev: string, d: any) {
  const now = Date.now();
  const id = String(d?.common?.msgId ?? "");
  if (id && seenIds.has(id)) { dupes++; return; }
  if (id) seenIds.add(id);
  const created = Number(d?.common?.createTime);
  // Events created before this connection opened are the initial replay (seen: up to ~65 s old).
  if (created && created < connectedAt - 2000) { stale++; return; }
  if (created) lags.push(now - created);
  const m = Math.floor((now - startedAt) / 60000);
  const row = perMin.get(m) ?? (perMin.set(m, {}), perMin.get(m)!);
  row[ev] = (row[ev] ?? 0) + 1;
}

async function open(attempt = 0): Promise<void> {
  if (stopping) return;
  conn = new TikTokLiveConnection(user, { signApiKey: key, enableExtendedGiftInfo: false });
  for (const ev of [WebcastEvent.CHAT, WebcastEvent.GIFT, WebcastEvent.LIKE, WebcastEvent.FOLLOW, WebcastEvent.SHARE, WebcastEvent.MEMBER, WebcastEvent.ROOM_USER])
    conn.on(ev as never, (d: any) => track(ev, d));
  conn.on(ControlEvent.DISCONNECTED as never, () => {
    if (stopping) return;
    drops++;
    console.log(`${ts()} disconnected → reconnecting`);
    setTimeout(() => open(0), 1000);
  });
  conn.on(WebcastEvent.STREAM_END as never, () => console.log(`${ts()} stream ended`));
  const t0 = Date.now();
  try {
    signCalls++;
    connectedAt = Date.now();
    await conn.connect();
    connects++;
    console.log(`${ts()} connected (#${connects}) in ${Date.now() - t0} ms`);
  } catch (e: any) {
    const msg = `${e?.constructor?.name}: ${String(e?.message ?? e).slice(0, 160)}`;
    errors.push(msg);
    const delay = Math.min(60000, 2000 * 2 ** attempt);
    console.log(`${ts()} connect failed (${msg}) → retry in ${delay} ms`);
    setTimeout(() => open(attempt + 1), delay);
  }
}
const ts = () => `[${((Date.now() - startedAt) / 1000).toFixed(0).padStart(4)}s]`;

await open();
setTimeout(() => { console.log(`${ts()} forcing a disconnect`); conn?.disconnect(); }, Math.min(minutes * 30000, 240000));
setTimeout(async () => {
  stopping = true;
  await conn?.disconnect().catch(() => {});
  const s = [...lags].sort((a, b) => a - b);
  const p = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))];
  console.log(`\nconnects ${connects} · drops ${drops} · connect attempts (each signs via Euler) ${signCalls} · errors ${errors.length}`);
  console.log(`initial-replay events dropped ${stale} · duplicate msgIds after reconnect ${dupes}`);
  console.log(`platform→us lag (incl. ~0.75 s PC clock skew): median ${p(0.5)} ms · p95 ${p(0.95)} ms · n=${s.length}`);
  console.log("events per minute:");
  for (const [m, row] of [...perMin].sort((a, b) => a[0] - b[0])) console.log(`  ${String(m).padStart(2)}  ${JSON.stringify(row)}`);
  if (errors.length) console.log("errors:", errors);
  process.exit(0);
}, minutes * 60000);
