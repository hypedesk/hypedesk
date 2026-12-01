// SPDX-License-Identifier: AGPL-3.0-only
// Spike #4 — recordings → scrubbed fixtures.
//   fixtures/tikfinity/<event>.json   messages seen on TikFinity's local WebSocket
//   fixtures/tiktok-direct/<event>.json  real TikTok LIVE events (tiktok-live-connector), one per type
// Viewers' ids, handles, nicknames, avatars, secUids, room/anchor ids and chat text are replaced; a self-check fails on leaks.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";

const files = readdirSync("recordings").filter((f) => f.endsWith(".jsonl"));
const lines = (f: string) => readFileSync(`recordings/${f}`, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));

// --- TikFinity: keep one of each message kind as-is (no personal data in state/config) -----------
mkdirSync("fixtures/tikfinity", { recursive: true });
for (const f of files.filter((f) => !f.startsWith("direct-"))) {
  for (const { raw } of lines(f)) {
    const msg = JSON.parse(raw);
    writeFileSync(`fixtures/tikfinity/${msg.event}.json`, JSON.stringify(msg, null, 2) + "\n");
  }
}

// --- Direct: scrub ----------------------------------------------------------------------------------
const ID_KEYS = new Set(["id", "idStr", "userId", "uid", "anchorId", "roomId", "shareTarget", "toUserId", "secUid", "msgId", "logId", "groupId"]);
const NAME_KEYS = new Set(["nickname", "displayId", "uniqueId"]);
const tokens = new Map<string, string>();
let n = 0;
const alias = (v: string, kind: string) => tokens.get(v) ?? (tokens.set(v, `${kind}${++n}`), tokens.get(v)!);

function scrub(v: any, parentKey = ""): any {
  if (Array.isArray(v)) return v.map((x) => scrub(x, parentKey));
  if (!v || typeof v !== "object") return v;
  const out: any = {};
  for (const [k, x] of Object.entries(v)) {
    if (typeof x === "string" && x && ID_KEYS.has(k) && parentKey !== "gift" && /^\d{6,}$|^MS4w/.test(x)) out[k] = alias(x, "9000000000000000");
    else if (typeof x === "string" && x && NAME_KEYS.has(k)) out[k] = alias(x, k === "nickname" ? "Viewer " : "viewer_");
    else if (k === "content" && typeof x === "string") out[k] = "sample chat message";
    else if (k === "avatarThumb" || k === "avatarMedium" || k === "avatarLarge") out[k] = { urlList: ["https://example.invalid/avatar.webp"] };
    else if (k.startsWith("deprecated") || k === "userVipInfo" || k === "stats") continue; // opaque protobuf buffers
    else out[k] = scrub(x, k);
  }
  return out;
}

mkdirSync("fixtures/tiktok-direct", { recursive: true });
const best = new Map<string, any>();
// Prefer samples that carry more structure: a finished gift streak, a chat with badges.
const richer = (e: any) => (e.event === "gift" && e.data?.repeatEnd) || (e.event === "chat" && e.data?.user?.badgeList?.length);
for (const f of files.filter((f) => f.startsWith("direct-"))) for (const e of lines(f)) if (!best.has(e.event) || (richer(e) && !richer(best.get(e.event)))) best.set(e.event, e);
for (const [ev, e] of best) {
  let text = JSON.stringify({ event: ev, data: scrub(e.data) }, null, 2);
  // Nicknames/handles also appear inside free text ("describe", display patterns): replace them there too.
  for (const [t, r] of [...tokens].sort((a, b) => b[0].length - a[0].length)) if (t.length >= 3) text = text.split(t).join(r);
  writeFileSync(`fixtures/tiktok-direct/${ev}.json`, text + "\n");
}
const all = readdirSync("fixtures/tiktok-direct").map((f) => readFileSync(`fixtures/tiktok-direct/${f}`, "utf8")).join("\n");
const leaked = [...tokens.keys()].filter((t) => t.length >= 3 && all.includes(t));
if (leaked.length) throw new Error(`scrub failed: ${leaked.length} token(s) leaked`);
if (/tiktokcdn\.com\/tos-[a-z0-9-]+-avt-/.test(all)) throw new Error("scrub failed: avatar URL leaked");
console.log(`tikfinity: ${readdirSync("fixtures/tikfinity").join(", ")}`);
console.log(`tiktok-direct: ${[...best.keys()].join(", ")} · ${tokens.size} tokens scrubbed, no leaks`);
