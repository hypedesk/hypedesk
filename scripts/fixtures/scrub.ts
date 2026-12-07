// SPDX-License-Identifier: AGPL-3.0-only
// Turns raw recordings into scrubbed fixtures (docs/fixtures.md). One fixture per key, the richest payload wins.
// Usage: bun scripts/fixtures/scrub.ts --out <dir> --key event.source,event.type <recording.jsonl|payload.json>...
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

// biome-ignore lint/suspicious/noExplicitAny: walks arbitrary upstream JSON
type Any = any;

// `user_id` / `channel_slug`: Kick webhook users (https://docs.kick.com/events/event-types).
const ID = ["id", "userId", "user_id"];
const LOGIN = ["login", "userName", "username", "uniqueId", "channel_slug"];
const NAME = ["name", "displayName", "nickname"];
const AVATAR = /^(profilePicture|profilePictureUrl|profileImageUrl|avatar|avatarUrl)$/;
// `user_input`: viewer text of an EventSub channel point redemption.
const TEXT = /^(text|message|comment|content|msgBody|user_input)$/;
const MIN = 3; // shorter values are too common to replace or check safely
const AVATAR_URL = "https://example.invalid/avatar.png";

function walk(v: Any, fn: (o: Any, key: string, parentKey?: string) => void, parentKey?: string) {
  if (!v || typeof v !== "object") return;
  for (const k of Object.keys(v)) {
    fn(v, k, parentKey);
    walk(v[k], fn, Array.isArray(v) ? parentKey : k);
  }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Scrubs personal data. Returns the scrubbed payloads and every original value that must not survive. */
export function scrub(payloads: unknown[]): { out: unknown[]; secrets: string[] } {
  const data = structuredClone(payloads);
  const aliases = new Map<string, string>(); // original value → alias ("user3", "100003", masked emote id)
  const users = new Map<string, number>(); // id or lower-cased login → user number
  let count = 0;
  const emotes: Any[] = [];

  // 1. Users (any object with an id and a login-like field) and emotes.
  walk(data, (o, k, parentKey) => {
    const v = o[k];
    if (!v || typeof v !== "object" || Array.isArray(v)) return;
    const user = (id: unknown, logins: unknown[], names: unknown[]) => {
      const ls = logins.filter((x): x is string => typeof x === "string");
      if (id == null || !ls.length) return;
      const keys = [String(id), ...ls.map((l) => l.toLowerCase())];
      // The same person on two platforms (different ids, same login) keeps one alias.
      const n = keys.map((x) => users.get(x)).find((x) => x != null) ?? ++count;
      for (const x of keys) users.set(x, n);
      aliases.set(String(id), String(100000 + n));
      for (const x of [...ls, ...names]) if (typeof x === "string") aliases.set(x, `user${n}`);
    };
    user(
      ID.map((f) => v[f]).find((x) => x != null),
      LOGIN.map((f) => v[f]),
      NAME.map((f) => v[f]),
    );
    // EventSub flattens users into `<prefix>_id`, `<prefix>_login`, `<prefix>_name` (user_, chatter_user_,
    // from_broadcaster_user_, recipient_user_…): what Streamer.bot sends for Twitch events (#206).
    for (const k of Object.keys(v).filter((k) => k.endsWith("_login"))) {
      const p = k.slice(0, -"login".length);
      user(v[`${p}id`], [v[k]], [v[`${p}name`]]);
    }
    if (parentKey === "emotes" || v.type === "emote") emotes.push(v);
  });
  const emoteNames = new Set(emotes.map((e) => e.name ?? e.text).filter(Boolean));
  const tokens = () => [...aliases.keys()].filter((t) => t.length >= MIN);
  const hasToken = (s: string) => tokens().some((t) => s.toLowerCase().includes(t.toLowerCase()));

  // 2. Channel emotes carry the channel name (e.g. "<login>HYPE"): their ids identify the channel too.
  for (const e of emotes) {
    if (typeof e.id === "string" && hasToken(String(e.name ?? e.text ?? ""))) {
      const masked = e.id.replace(/[^_]*$/, (m: string) => "0".repeat(m.length));
      if (masked !== e.id) aliases.set(e.id, masked);
    }
  }

  // 3. Avatars and chat text. Text keeps its length (emote indexes stay valid), emote names and user tokens.
  const secrets: string[] = [];
  walk(data, (o, k) => {
    const v = o[k];
    if (typeof v !== "string") return;
    if (AVATAR.test(k)) {
      secrets.push(v);
      o[k] = AVATAR_URL;
    } else if (TEXT.test(k)) {
      const masked = v
        .split(/(\s+)/)
        .map((w) => (emoteNames.has(w) || hasToken(w) ? w : w.replace(/[\p{L}\p{N}]/gu, "x")))
        .join("");
      if (masked !== v) secrets.push(v);
      o[k] = masked;
    }
  });

  // 4. Replace every token everywhere (text, URLs, emote names), longest first, keeping lower/capitalized case.
  let json = JSON.stringify(data);
  for (const t of tokens().sort((a, b) => b.length - a.length)) {
    const alias = aliases.get(t) ?? "";
    const cap = alias.charAt(0).toUpperCase() + alias.slice(1);
    json = json.replace(new RegExp(escapeRe(t), "gi"), (m) =>
      m === m.toLowerCase() ? alias : cap,
    );
  }
  return { out: JSON.parse(json), secrets: [...tokens(), ...secrets] };
}

/** Secrets (≥ 3 chars) that still appear in `text`, case-insensitively. */
export function findLeaks(secrets: string[], text: string): string[] {
  const hay = text.toLowerCase();
  return [...new Set(secrets)].filter((s) => s.length >= MIN && hay.includes(s.toLowerCase()));
}

const read = (file: string): unknown[] => {
  const text = readFileSync(file, "utf8");
  if (!file.endsWith(".jsonl")) return [JSON.parse(text)];
  return text
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
};

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    options: { out: { type: "string" }, key: { type: "string" } },
    allowPositionals: true,
  });
  if (!values.out || !values.key || positionals.length === 0) {
    console.error("usage: scrub.ts --out <dir> --key <path[,path]> <file>...");
    process.exit(2);
  }
  const paths = values.key.split(",").map((p) => p.split("."));
  const keyOf = (p: Any) => paths.map((path) => path.reduce((v, k) => v?.[k], p)).join(".");

  const { out, secrets } = scrub(positionals.flatMap(read));
  const best = new Map<string, string>();
  for (const p of out) {
    const key = keyOf(p);
    const json = `${JSON.stringify(p, null, 2)}\n`;
    if (!/^[\w.-]+$/.test(key)) throw new Error(`bad fixture key "${key}"`);
    if (json.length > (best.get(key)?.length ?? 0)) best.set(key, json);
  }
  // Self-check before anything is written: no original value may survive.
  const leaks = findLeaks(secrets, [...best.values()].join("\n"));
  if (leaks.length) {
    console.error(`scrub failed: ${leaks.length} value(s) leaked, nothing written`);
    process.exit(1);
  }
  mkdirSync(values.out, { recursive: true });
  for (const [key, json] of best) {
    writeFileSync(join(values.out, `${key}.json`), json);
    console.log(join(values.out, `${key}.json`));
  }
  console.log(`scrubbed ${new Set(secrets).size} value(s), no leaks`);
}
