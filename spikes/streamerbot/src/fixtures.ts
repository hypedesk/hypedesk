// SPDX-License-Identifier: AGPL-3.0-only
// Spike #2 — turns raw recordings into scrubbed fixtures: one file per event type in fixtures/recorded/.
// Scrubbing: every user id / login / display name seen in the recordings is replaced (also inside emote names and URLs),
// avatars are replaced, channel emote ids are replaced, and the envelope timestamp is normalized to UTC.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";

const KEEP = /^(Twitch|Kick|YouTube|Streamlabs|StreamElements|Kofi)\./;
const SKIP = new Set(["Twitch.PresentViewers", "Kick.PresentViewers", "YouTube.PresentViewers"]);

const events = readdirSync("recordings")
  .filter((f) => f.endsWith(".jsonl"))
  .flatMap((f) => readFileSync(`recordings/${f}`, "utf8").trim().split("\n").map((l) => JSON.parse(l)));

// 1. Collect sensitive tokens from every user-like object.
const tokens = new Map<string, string>();
let n = 0;
const fake = (kind: string) => `${kind}${++n}`;
(function walk(v: any) {
  if (!v || typeof v !== "object") return;
  if (typeof v.login === "string" && typeof v.id === "string") {
    const alias = fake("user");
    tokens.set(v.id, String(100000 + n));
    for (const k of ["login", "name"]) if (v[k]) tokens.set(String(v[k]), k === "login" ? alias : alias[0].toUpperCase() + alias.slice(1));
  }
  // EventSub-style flat users (RewardRedemption, AdRun…): <prefix>user_id / user_login / user_name.
  for (const k of Object.keys(v)) {
    const m = /^(.*)user_login$/.exec(k);
    if (!m || typeof v[k] !== "string") continue;
    const alias = fake("user");
    if (v[`${m[1]}user_id`]) tokens.set(String(v[`${m[1]}user_id`]), String(100000 + n));
    tokens.set(v[k], alias);
    if (v[`${m[1]}user_name`]) tokens.set(String(v[`${m[1]}user_name`]), alias[0].toUpperCase() + alias.slice(1));
  }
  for (const k of Object.keys(v)) walk(v[k]);
})(events);
// Channel emotes carry the channel name as prefix (e.g. "<login>KAWAI"): scrub their ids too.
(function walk(v: any) {
  if (!v || typeof v !== "object") return;
  if (typeof v.name === "string" && typeof v.id === "string" && /^emotesv2_/.test(v.id)) {
    if ([...tokens.keys()].some((t) => t.length > 3 && v.name.toLowerCase().includes(t.toLowerCase()))) tokens.set(v.id, `emotesv2_${"0".repeat(32)}`);
  }
  for (const k of Object.keys(v)) walk(v[k]);
})(events);

function scrub(text: string) {
  // Longest first so a login inside a channel emote name (e.g. "<login>KAWAI") is handled consistently, case-insensitive.
  for (const [t, r] of [...tokens].sort((a, b) => b[0].length - a[0].length)) {
    if (t.length < 3) continue;
    text = text.replace(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), (m) => (m === m.toLowerCase() ? r.toLowerCase() : r));
  }
  return text
    .replace(/https:\/\/files\.kick\.com\/images\/user\/[^"]+/g, "https://example.invalid/avatar.webp")
    .replace(/https:\/\/static-cdn\.jtvnw\.net\/jtv_user_pictures\/[^"]+/g, "https://example.invalid/avatar.png")
    .replace(/"user_input": "(?:[^"\\]|\\.)+"/g, '"user_input": "sample redemption text"')
    .replace(/"instanceId":"[^"]+"/g, '"instanceId":"00000000-0000-0000-0000-000000000000"');
}

mkdirSync("fixtures/recorded", { recursive: true });
const firstOf = new Map<string, any>();
for (const e of events) {
  const key = `${e.event.source}.${e.event.type}`;
  if (!KEEP.test(key) || SKIP.has(key)) continue;
  // Prefer the richest sample (most emotes/parts), else the first one.
  const prev = firstOf.get(key);
  const score = (x: any) => (x.data?.parts?.length ?? 0) + (x.data?.emotes?.length ?? 0);
  if (!prev || score(e) > score(prev)) firstOf.set(key, e);
}
for (const [key, e] of firstOf) {
  const { receivedAt, ...msg } = e;
  msg.timeStamp = new Date(msg.timeStamp).toISOString();
  writeFileSync(`fixtures/recorded/${key}.json`, scrub(JSON.stringify(msg, null, 2)) + "\n");
  console.log(`fixtures/recorded/${key}.json`);
}
// Self-check: no original token may survive.
const leaked = [...tokens.keys()].filter((t) => t.length >= 3 && readdirSync("fixtures/recorded").some((f) => readFileSync(`fixtures/recorded/${f}`, "utf8").toLowerCase().includes(t.toLowerCase())));
if (leaked.length) throw new Error(`scrub failed, ${leaked.length} token(s) leaked`);
console.log(`scrubbed ${tokens.size} token(s), no leaks`);
