// SPDX-License-Identifier: AGPL-3.0-only
// UNOFFICIAL: TikFinity Desktop's local WebSocket (ws://127.0.0.1:21213) has no published format. The only doc,
// https://tikfinity.zerody.one/tiktok/dapi, confirms the endpoint exists (read 2026-12-04). Shapes come from a real
// TikTok LIVE recorded in spike #94 (docs/spikes.md → "TikFinity: TikTok events (#4)"): a flat `{ event, data }`
// with the user's fields at the top of `data`. Gifts were not recorded yet: they follow tiktok-live-connector v1's
// flat gift fields (giftType, repeatEnd, repeatCount, diamondCount, giftName, giftPictureUrl), with a fallback to
// the nested v2 `gift.*` shape. Stickers (`emote`) and chat `emotes` were not recorded yet either (#263): they follow
// tiktok-live-connector v1 (main, src/lib/webcastDataConverter.js: flat emoteId/emoteImageUrl, chat emotes as
// { emoteId, emoteImageUrl, placeInComment }), with a fallback to v2 (ts-rewrite, tiktok-live-proto v3: emoteList[],
// { index, emote }, image.urlList). TikTok rules: BRIEF §4 → "TikTok rules".
import type {
  ChatMessage,
  MessageFragment,
  StreamEvent,
  UnifiedUser,
  ViewerStats,
} from "@hypedesk/shared";

export const SOURCE_ID = "tiktok:tikfinity";
/** Events normalize() maps or drops on purpose: anything else is unmapped (#206). */
export const KNOWN_EVENTS: ReadonlySet<string> = new Set([
  "chat",
  "emote",
  "gift",
  "like",
  "follow",
  "share",
  "roomUser",
  "member",
  "liveStatusChange",
  "state_update",
  "config",
]);

/** What the normalizer emits. Likes are raw per-message here; the source aggregates them per user. */
export type Normalized = ChatMessage | StreamEvent | ViewerStats;

// biome-ignore lint/suspicious/noExplicitAny: upstream payloads are untyped JSON
type Data = any;

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));

function user(d: Data): UnifiedUser {
  const badges = (Array.isArray(d.userBadges) ? d.userBadges : [])
    .filter((b: Data) => b?.url || b?.name)
    .map((b: Data) => ({
      id: str(b.privilegeId ?? b.badgeSceneType ?? b.type),
      ...(b.url ? { imageUrl: String(b.url) } : {}),
      label: str(b.name ?? b.type),
    }));
  return {
    platform: "tiktok",
    id: str(d.userId),
    login: str(d.uniqueId),
    displayName: str(d.nickname || d.uniqueId),
    ...(d.profilePictureUrl ? { avatarUrl: String(d.profilePictureUrl) } : {}),
    badges,
    roles: {
      // userIdentity comes on chat only (spike #4).
      broadcaster: !!d.userIdentity?.isAnchor,
      mod: !!(d.isModerator || d.userIdentity?.isModeratorOfAnchor),
      vip: false,
      subscriber: !!(d.isSubscriber || d.userIdentity?.isSubscriberOfAnchor),
    },
  };
}

type Emote = Extract<MessageFragment, { type: "emote" }>;

/** v1 flat `{ emoteId, emoteImageUrl }` or v2 `{ emoteId, image: { urlList } }`, optionally wrapped in `emote`. */
function emoteOf(x: Data, fallback: string): Emote | undefined {
  const e = x?.emote ?? x;
  const url = e?.emoteImageUrl ?? e?.image?.imageUrl ?? e?.image?.url ?? e?.image?.urlList?.[0];
  if (typeof url !== "string" || !url) return undefined;
  // TikTok emote ids are numeric: never show one as the name (alt text, text fallback).
  const name = str(e.name ?? e.emoteName ?? e.emoteId ?? e.id).trim();
  return {
    type: "emote",
    name: name && !/^\d+$/.test(name) ? name : fallback,
    imageUrl: url,
    provider: "native",
  };
}

/** The comment split around its emotes: each goes in at its 0-based index (placeInComment, v2 `index`). */
function chatFragments(text: string, emotes: unknown): MessageFragment[] {
  // ponytail: the index is taken in code points (never splits a surrogate pair); the unit is unverified until a
  // recording settles it (#270).
  const chars = [...text];
  const placed = (Array.isArray(emotes) ? emotes : [])
    .map((x: Data) => ({ at: Number(x?.placeInComment ?? x?.index), emote: emoteOf(x, ":emote:") }))
    .filter((x): x is { at: number; emote: Emote } => !!x.emote)
    .map((x) => ({
      ...x,
      at: Number.isFinite(x.at)
        ? Math.min(Math.max(0, Math.trunc(x.at)), chars.length)
        : chars.length,
    }))
    .sort((a, b) => a.at - b.at);
  const out: MessageFragment[] = [];
  let from = 0;
  for (const { at, emote } of placed) {
    if (at > from) out.push({ type: "text", text: chars.slice(from, at).join("") });
    out.push(emote);
    from = Math.max(from, at);
  }
  if (from < chars.length || out.length === 0)
    out.push({ type: "text", text: chars.slice(from).join("") });
  return out;
}

/**
 * The capture key of a frame whose shape is still synthetic (#263), so the source captures it even when it maps.
 * Drop an entry once a recording replaces its fixture.
 */
export function unverified(frame: unknown): string | undefined {
  const f = frame as Data;
  if (f?.event === "emote") return "emote";
  if (f?.event === "chat" && Array.isArray(f.data?.emotes) && f.data.emotes.length)
    return "chat.emotes";
  return undefined;
}

/** Native TikTok msgId: the direct connector uses the same, so the bus can dedupe across sources (#94). */
export const msgIdOf = (frame: unknown): string | undefined => {
  const id = (frame as Data)?.data?.msgId;
  return id === undefined || id === null || id === "" ? undefined : String(id);
};

/** TikTok's createTime (ms), if the payload has one. */
export const createdAt = (frame: unknown): number | undefined => {
  const t = Number((frame as Data)?.data?.createTime);
  return Number.isFinite(t) && t > 0 ? t : undefined;
};

/** One TikFinity frame → unified items. `now` is the receive time for payloads without createTime. */
export function normalize(frame: unknown, now: number = Date.now()): Normalized[] {
  const f = frame as Data;
  const d: Data = f?.data;
  if (typeof f?.event !== "string" || !d || typeof d !== "object") return [];
  const base = {
    id: `tiktok:${str(d.msgId)}`,
    platform: "tiktok" as const,
    sourceId: SOURCE_ID,
    timestamp: createdAt(frame) ?? now,
  };
  const ev = (type: StreamEvent["type"], extra: Partial<StreamEvent> = {}): StreamEvent[] => [
    { ...base, type, user: user(d), ...extra },
  ];

  switch (f.event) {
    case "chat": {
      const text = str(d.comment);
      return [{ ...base, user: user(d), text, fragments: chatFragments(text, d.emotes) }];
    }
    case "emote": {
      // A sticker: an emote-only message. One without a usable image is dropped, never an empty bubble.
      const fragments = (Array.isArray(d.emoteList) ? d.emoteList : [d])
        .map((x: Data) => emoteOf(x, ":sticker:"))
        .filter((x: Emote | undefined): x is Emote => !!x);
      // Text-only views (user card, TTS, logs) get the names, like Twitch's emote-only text.
      const text = fragments.map((f: Emote) => f.name).join(" ");
      return fragments.length ? [{ ...base, user: user(d), text, fragments }] : [];
    }
    case "gift": {
      const type = Number(d.giftType ?? d.gift?.type);
      // Streakable gifts repeat while the combo runs; only repeatEnd is final (BRIEF §4).
      if (type === 1 && !d.repeatEnd) return [];
      const diamonds = Number(d.diamondCount ?? d.gift?.diamondCount) || 0;
      const count = Number(d.repeatCount) || 1;
      const name = d.giftName ?? d.gift?.name;
      const image = d.giftPictureUrl ?? d.gift?.image?.urlList?.[0];
      return ev("tiktokGift", {
        amount: diamonds * count,
        ...(name ? { giftName: String(name) } : {}),
        ...(image ? { giftImageUrl: String(image) } : {}),
      });
    }
    case "like":
      return ev("like", { amount: Number(d.likeCount) || 1 });
    case "follow":
      return ev("follow");
    case "share":
      return ev("share");
    case "roomUser": {
      const viewers = Math.max(0, Math.trunc(Number(d.viewerCount) || 0));
      return [{ platform: "tiktok", viewers, updatedAt: now }];
    }
    // member (joins) stays out of the feed (BRIEF §4); liveStatusChange is handled by the source;
    // state_update and config are TikFinity's own UI state.
    default:
      return [];
  }
}
