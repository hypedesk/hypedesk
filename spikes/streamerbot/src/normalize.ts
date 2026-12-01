// SPDX-License-Identifier: AGPL-3.0-only
// Spike #2 — maps Streamer.bot payloads (fixtures/) to the unified event model in BRIEF §4 and lists the gaps.
import { readFileSync, readdirSync } from "node:fs";

// --- Unified model (copy of BRIEF §4, trimmed) -------------------------------
type Platform = "twitch" | "kick" | "tiktok" | "youtube" | "donations";
interface UnifiedUser {
  platform: Platform; id: string; login: string; displayName: string; avatarUrl?: string; color?: string;
  badges: { id: string; imageUrl?: string; label: string }[];
  roles: { broadcaster: boolean; mod: boolean; vip: boolean; subscriber: boolean };
}
type MessageFragment =
  | { type: "text"; text: string }
  | { type: "emote"; name: string; imageUrl: string; provider: "native" | "7tv" | "bttv" | "ffz" }
  | { type: "mention"; login: string };
interface ChatMessage {
  id: string; platform: Platform; sourceId: string; user: UnifiedUser; text: string; fragments: MessageFragment[];
  timestamp: number; isFirstMessage?: boolean; isHighlighted?: boolean; replyTo?: { id: string; login: string; text: string };
}
type StreamEventType = "follow" | "sub" | "resub" | "giftSub" | "cheer" | "raid" | "superChat" | "membership" | "kicksGift" | "donation";
interface StreamEvent {
  id: string; platform: Platform; sourceId: string; type: StreamEventType; user?: UnifiedUser;
  amount?: number; currency?: string; message?: string; giftName?: string; timestamp: number;
}

// --- Helpers -----------------------------------------------------------------
const gaps = new Map<string, Set<string>>();
const gap = (key: string, what: string) => (gaps.get(key) ?? gaps.set(key, new Set()).get(key)!).add(what);
const SRC = (p: Platform) => `${p}:streamerbot`;
// Streamer.bot role: 1 viewer, 2 VIP, 3 moderator, 4 broadcaster (same scale on Twitch and Kick).
const roles = (role = 1, subscriber = false) => ({ broadcaster: role === 4, mod: role >= 3, vip: role === 2, subscriber });
const provider = (s = ""): "native" | "7tv" | "bttv" | "ffz" => (/7tv/i.test(s) ? "7tv" : /bttv|betterttv/i.test(s) ? "bttv" : /ffz|frankerfacez/i.test(s) ? "ffz" : "native");

function user(p: Platform, u: any, key: string): UnifiedUser | undefined {
  if (!u) return undefined;
  if (!u.badges && p !== "youtube") gap(key, "user.badges missing");
  return {
    platform: p, id: String(u.id), login: String(u.login ?? "").toLowerCase(), displayName: u.name ?? u.login,
    avatarUrl: u.profilePicture ?? u.profileImageUrl ?? undefined, color: u.color ?? undefined,
    badges: (u.badges ?? []).map((b: any) => ({ id: b.id ?? `${b.name}/${b.version}`, imageUrl: b.imageUrl, label: b.name })),
    roles: p === "youtube"
      ? { broadcaster: !!u.isOwner, mod: !!u.isModerator, vip: false, subscriber: !!u.isSponsor }
      : roles(u.role, !!(u.subscribed ?? u.isSubscribed)),
  };
}

function fragments(parts: any[] | undefined, key: string): MessageFragment[] {
  if (!parts) return [];
  const out: MessageFragment[] = [];
  for (const part of parts) {
    if (part.type === "emote") out.push({ type: "emote", name: part.text, imageUrl: part.imageUrl, provider: provider(part.source) });
    else if (part.type === "text") {
      // No platform sends a "mention" part through Streamer.bot: split @login out of text ourselves.
      for (const piece of String(part.text).split(/(@\w+)/)) {
        if (!piece) continue;
        out.push(piece.startsWith("@") ? { type: "mention", login: piece.slice(1).toLowerCase() } : { type: "text", text: piece });
      }
    } else {
      gap(key, `unknown part type "${part.type}"`);
      out.push({ type: "text", text: part.text ?? "" });
    }
  }
  return out;
}

const time = (...c: (string | undefined)[]) => {
  for (const v of c) if (v && !Number.isNaN(Date.parse(v))) return Date.parse(v);
  return Date.now();
};

// --- Mappers -----------------------------------------------------------------
type Out = ChatMessage | StreamEvent | null;
const mappers: Record<string, (d: any, env: any, key: string) => Out> = {
  "Twitch.ChatMessage": (d, env, key) => ({
    id: `twitch:${d.messageId}`, platform: "twitch", sourceId: SRC("twitch"), user: user("twitch", d.user, key)!,
    text: d.text, fragments: fragments(d.parts, key), timestamp: time(d.meta?.createdAt, d.createdAt, env.timeStamp),
    isFirstMessage: !!d.meta?.firstMessage, isHighlighted: !!d.meta?.isHighlighted,
    replyTo: d.isReply && d.reply ? { id: `twitch:${d.reply.msgId}`, login: d.reply.userLogin, text: d.reply.msgBody } : undefined,
  }),
  "Kick.ChatMessage": (d, env, key) => {
    if (d.FirstMessage === undefined) gap(key, "no first-message flag on the message (only the separate Kick.FirstWords event, per session)");
    gap(key, "no platform timestamp: only Streamer.bot's envelope timeStamp");
    return {
      id: `kick:${d.messageId}`, platform: "kick", sourceId: SRC("kick"), user: user("kick", d.user, key)!,
      text: d.text, fragments: fragments(d.parts, key), timestamp: time(env.timeStamp), isFirstMessage: d.FirstMessage,
      replyTo: d.isReply && d.reply ? { id: `kick:${d.reply.messageId}`, login: d.reply.sender?.login ?? d.reply.sender?.username, text: d.reply.content } : undefined,
    };
  },
  "YouTube.Message": (d, env, key) => {
    gap(key, "no badges; roles only from isOwner/isModerator/isSponsor");
    return {
      id: `youtube:${d.eventId}`, platform: "youtube", sourceId: SRC("youtube"), user: user("youtube", d.user, key)!,
      text: d.message, fragments: fragments(d.parts, key), timestamp: time(d.publishedAt, env.timeStamp), isFirstMessage: !!d.meta?.FirstMessage,
    };
  },
  "Twitch.Follow": (d, env, key) => (gap(key, "follower is in targetUser (not user); no role/badge info"), ev("twitch", "follow", key, env, d, { user: user("twitch", d.targetUser, key) }, d.followedAt)),
  "Twitch.Sub": (d, env, key) => ev("twitch", "sub", key, env, d, { user: user("twitch", d.user, key), amount: 1, message: d.systemMessage }, d.createdAt),
  "Twitch.ReSub": (d, env, key) => ev("twitch", "resub", key, env, d, { user: user("twitch", d.user, key), amount: d.cumulativeMonths, message: d.text }, d.createdAt),
  "Twitch.GiftSub": (d, env, key) => (gap(key, "recipient has no slot in StreamEvent"), ev("twitch", "giftSub", key, env, d, { user: user("twitch", d.user, key), amount: 1 }, d.createdAt)),
  "Twitch.GiftBomb": (d, env, key) => (gap(key, "each recipient also arrives as Twitch.GiftSub (fromCommunitySubGift) → dedupe by communityGiftId"), ev("twitch", "giftSub", key, env, d, { user: user("twitch", d.user, key), amount: d.total }, d.createdAt)),
  "Twitch.Cheer": (d, env, key) => ev("twitch", "cheer", key, env, d, { user: user("twitch", d.user, key), amount: d.bits, message: d.text }, d.createdAt),
  "Twitch.Raid": (d, env, key) => ev("twitch", "raid", key, env, d, { user: user("twitch", d.raider, key), amount: d.viewers }, d.createdAt),
  "Kick.Follow": (d, env, key) => ev("kick", "follow", key, env, d, { user: user("kick", d.user, key) }, d.timestamp),
  "Kick.Subscription": (d, env, key) => (gap(key, "no tier and no message id"), ev("kick", "sub", key, env, d, { user: user("kick", d.user, key), amount: d.duration }, d.subscribedAt)),
  "Kick.Resubscription": (d, env, key) => ev("kick", "resub", key, env, d, { user: user("kick", d.user, key), amount: d.duration }, d.subscribedAt),
  "Kick.GiftSubscription": (d, env, key) => ev("kick", "giftSub", key, env, d, { user: d.isAnonymous ? undefined : user("kick", d.user, key), amount: 1 }, d.subscribedAt),
  "Kick.MassGiftSubscription": (d, env, key) => ev("kick", "giftSub", key, env, d, { user: d.isAnonymous ? undefined : user("kick", d.user, key), amount: d.recipients?.length }, d.subscribedAt),
  "YouTube.SuperChat": (d, env, key) => ev("youtube", "superChat", key, env, d, { user: user("youtube", d.user, key), amount: d.decimalAmount, currency: d.currencyCode, message: d.message }, d.publishedAt),
  "YouTube.NewSponsor": (d, env, key) => ev("youtube", "membership", key, env, d, { user: user("youtube", d.user, key), amount: 1, giftName: d.levelName }, d.publishedAt),
  "YouTube.MembershipGift": (d, env, key) => (gap(key, "no giftMembership type in StreamEventType; mapped to membership"), ev("youtube", "membership", key, env, d, { user: user("youtube", d.user, key), amount: d.count, giftName: d.tier }, d.publishedAt)),
  // Session-level "first words" events duplicate the chat message; the bus should drop them.
  "Twitch.FirstWord": () => null,
  "Kick.FirstWords": () => null,
};

let syntheticIds = 0;
function ev(p: Platform, type: StreamEventType, key: string, env: any, d: any, rest: Partial<StreamEvent>, at?: string): StreamEvent {
  const native = d.messageId ?? d.id ?? d.eventId;
  if (!native) gap(key, "no native event id → dedupe needs a synthetic id (user + type + time)");
  return { id: `${p}:${native ?? `syn-${++syntheticIds}`}`, platform: p, sourceId: SRC(p), type, timestamp: time(at, env.timeStamp), ...rest };
}

// --- Run -----------------------------------------------------------------------
const verbose = process.argv.includes("-v");
for (const dir of ["recorded", "synthetic"]) {
  for (const f of readdirSync(`fixtures/${dir}`).sort()) {
    const msg = JSON.parse(readFileSync(`fixtures/${dir}/${f}`, "utf8"));
    const key = `${msg.event.source}.${msg.event.type}`;
    const map = mappers[key];
    if (!map) { console.log(`--   ${dir}/${key}: no mapper (not part of the unified model yet)`); continue; }
    const out = map(msg.data, msg, key);
    console.log(`OK   ${dir}/${key} → ${out ? ("text" in out ? "ChatMessage" : `StreamEvent.${out.type}`) : "dropped (duplicate of chat)"}`);
    if (verbose && out) console.log(JSON.stringify(out, null, 1));
  }
}
console.log("\nGaps:");
for (const [k, s] of [...gaps].sort()) for (const g of s) console.log(`  ${k.padEnd(28)} ${g}`);
