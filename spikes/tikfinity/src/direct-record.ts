// SPDX-License-Identifier: AGPL-3.0-only
// Spike #4 — while the developer can't go live, record REAL TikTok LIVE events from any public live with
// tiktok-live-connector (no login), to learn TikTok's event shapes. Usage: bun src/direct-record.ts <uniqueId> [seconds]
// UNOFFICIAL: TikTok has no public LIVE API. https://github.com/zerodytrash/TikTok-Live-Connector
import { TikTokLiveConnection, WebcastEvent, ControlEvent } from "tiktok-live-connector";
import { appendFileSync, mkdirSync } from "node:fs";

const user = process.argv[2];
const seconds = Number(process.argv[3] ?? 120);
if (!user) throw new Error("usage: bun src/direct-record.ts <uniqueId> [seconds]");
mkdirSync("recordings", { recursive: true });
const file = `recordings/direct-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.jsonl`;

const EVENTS = [
  WebcastEvent.CHAT, WebcastEvent.GIFT, WebcastEvent.LIKE, WebcastEvent.FOLLOW, WebcastEvent.SHARE, WebcastEvent.MEMBER,
  WebcastEvent.ROOM_USER, WebcastEvent.SUBSCRIBE, WebcastEvent.EMOTE, WebcastEvent.ENVELOPE, WebcastEvent.QUESTION_NEW,
  WebcastEvent.SUPER_FAN, WebcastEvent.STREAM_END, WebcastEvent.LIVE_INTRO, WebcastEvent.IM_DELETE,
].filter(Boolean);

const counts = new Map<string, number>();
// enableExtendedGiftInfo: true fails without a paid Euler Stream plan ("requires a Business plan").
const conn = new TikTokLiveConnection(user, { enableExtendedGiftInfo: false });
const bigint = (_k: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);

for (const ev of EVENTS) {
  conn.on(ev as never, (data: any) => {
    const now = Date.now();
    counts.set(ev, (counts.get(ev) ?? 0) + 1);
    appendFileSync(file, JSON.stringify({ receivedAt: now, event: ev, data }, bigint) + "\n");
    const n = counts.get(ev)!;
    if (n <= 3 || ev === WebcastEvent.GIFT) {
      const created = Number(data?.common?.createTime ?? data?.createTime);
      console.log(`${ev.padEnd(12)} #${n}${created ? ` · platform→us ${now - created} ms` : ""}`);
    }
  });
}
conn.on(ControlEvent.DISCONNECTED as never, () => console.log("disconnected"));
conn.on(ControlEvent.ERROR as never, (e: any) => console.log("error:", e?.info ?? e?.message ?? e));

const state = await conn.connect();
console.log(`connected to @${user} · roomId=${(state as any)?.roomId} · recording ${seconds}s → ${file}`);
setTimeout(() => {
  console.log("counts:", Object.fromEntries(counts));
  conn.disconnect();
  process.exit(0);
}, seconds * 1000);
