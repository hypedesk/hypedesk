// SPDX-License-Identifier: AGPL-3.0-only
// Spikes #4, #94 — recordings → scrubbed fixtures.
//   fixtures/tiktok-direct/<event>.json  real TikTok LIVE events (tiktok-live-connector), one per type
//   fixtures/tikfinity/<event>.json      TikFinity Desktop's local WebSocket messages (flat format), one per type
// Viewers' ids, handles, nicknames, avatars, bios, secUids, room/anchor ids, signatures and chat text are replaced;
// a self-check fails on leaks. recordings/ stays gitignored: it holds personal data.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const files = readdirSync("recordings").filter((f) => f.endsWith(".jsonl")).sort();
const lines = (f: string) => readFileSync(`recordings/${f}`, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));

const ID_KEYS = new Set(["id", "idStr", "userId", "uid", "anchorId", "roomId", "shareTarget", "toUserId", "secUid", "msgId", "logId", "groupId", "tikfinityUserId"]);
const NAME_KEYS = new Set(["nickname", "displayId", "uniqueId", "tikfinityUsername"]);
const AVATAR = "https://example.invalid/avatar.webp";
const tokens = new Map<string, string>();
let n = 0;
const alias = (v: string, kind: string) => tokens.get(v) ?? (tokens.set(v, `${kind}${++n}`), tokens.get(v)!);

function scrub(v: any, parentKey = ""): any {
  if (Array.isArray(v)) return v.map((x) => scrub(x, parentKey));
  if (!v || typeof v !== "object") return v;
  const out: any = {};
  for (const [k, x] of Object.entries(v)) {
    // Numeric TikTok ids, secUids (MS4w…) and TikFinity's own account UUIDs.
    if (typeof x === "string" && x && ID_KEYS.has(k) && parentKey !== "gift" && /^\d{6,}$|^MS4w|^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(x)) out[k] = alias(x, "9000000000000000");
    else if (typeof x === "string" && x && NAME_KEYS.has(k)) out[k] = alias(x, k === "nickname" ? "Viewer " : "viewer_");
    else if ((k === "content" || k === "comment") && typeof x === "string") out[k] = "sample chat message";
    else if (k === "avatarThumb" || k === "avatarMedium" || k === "avatarLarge") out[k] = { urlList: [AVATAR] };
    else if (k === "profilePictureUrl") out[k] = AVATAR;
    else if (k === "profilePictureUrls") out[k] = [AVATAR];
    else if (k === "bioDescription" || k === "ecStreamerKey") out[k] = "";
    else if (k === "signature" && typeof x === "string") out[k] = "sample-signature";
    else if (k === "followerCount" || k === "followingCount") out[k] = typeof x === "string" ? "0" : 0; // keep the wire type
    else if (k.startsWith("deprecated") || k === "userVipInfo" || k === "stats") continue; // opaque protobuf buffers
    else out[k] = scrub(x, k);
  }
  return out;
}

function write(dir: string, best: Map<string, any>) {
  mkdirSync(dir, { recursive: true });
  for (const [ev, msg] of best) {
    let text = JSON.stringify(msg, null, 2);
    // Nicknames/handles also appear inside free text ("describe", display patterns): replace them there too.
    for (const [t, r] of [...tokens].sort((a, b) => b[0].length - a[0].length)) if (t.length >= 3) text = text.split(t).join(r);
    writeFileSync(`${dir}/${ev}.json`, text + "\n");
  }
}

// --- Direct ------------------------------------------------------------------------------------------
const direct = new Map<string, any>();
// Prefer samples that carry more structure: a finished gift streak, a chat with badges.
const richer = (e: any) => (e.event === "gift" && e.data?.repeatEnd) || (e.event === "chat" && e.data?.user?.badgeList?.length);
for (const f of files.filter((f) => f.startsWith("direct-"))) for (const e of lines(f)) if (!direct.has(e.event) || (richer(e) && !richer(direct.get(e.event)))) direct.set(e.event, e);
write("fixtures/tiktok-direct", new Map([...direct].map(([ev, e]) => [ev, { event: ev, data: scrub(e.data) }])));

// --- TikFinity ---------------------------------------------------------------------------------------
// One message per event type; for chat prefer one with badges. The latest recording wins.
const tikfinity = new Map<string, any>();
const richerTf = (m: any) => m.event === "chat" && m.data?.userBadges?.length;
for (const f of files.filter((f) => !f.startsWith("direct-")))
  for (const { raw } of lines(f)) {
    const m = JSON.parse(raw);
    if (!tikfinity.has(m.event) || !richerTf(tikfinity.get(m.event)) || richerTf(m)) tikfinity.set(m.event, m);
  }
write("fixtures/tikfinity", new Map([...tikfinity].map(([ev, m]) => [ev, scrub(m)])));

// --- Leak self-check ---------------------------------------------------------------------------------
const all = ["fixtures/tiktok-direct", "fixtures/tikfinity"].flatMap((d) => readdirSync(d).map((f) => readFileSync(`${d}/${f}`, "utf8"))).join("\n");
const leaked = [...tokens.keys()].filter((t) => t.length >= 3 && all.includes(t));
if (leaked.length) throw new Error(`scrub failed: ${leaked.length} token(s) leaked`);
if (/tiktokcdn[^"]*-avt-/.test(all)) throw new Error("scrub failed: avatar URL leaked");
console.log(`tiktok-direct: ${[...direct.keys()].join(", ")}`);
console.log(`tikfinity: ${[...tikfinity.keys()].join(", ")}`);
console.log(`${tokens.size} tokens scrubbed, no leaks`);
