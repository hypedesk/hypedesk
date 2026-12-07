// SPDX-License-Identifier: AGPL-3.0-only
// UNOFFICIAL: TikFinity Desktop's local WebSocket (ws://127.0.0.1:21213) has no published format. The only doc,
// https://tikfinity.zerody.one/tiktok/dapi, confirms the endpoint exists (read 2026-12-04). Shapes come from a real
// TikTok LIVE recorded in spike #94 (docs/spikes.md → "TikFinity: TikTok events (#4)"): a flat `{ event, data }`
// with the user's fields at the top of `data`. Gifts were not recorded yet: they follow tiktok-live-connector v1's
// flat gift fields (giftType, repeatEnd, repeatCount, diamondCount, giftName, giftPictureUrl), with a fallback to
// the nested v2 `gift.*` shape. TikTok rules: BRIEF §4 → "TikTok rules".
import type { ChatMessage, StreamEvent, UnifiedUser, ViewerStats } from "@hypedesk/shared";

export const SOURCE_ID = "tiktok:tikfinity";
/** Events normalize() maps or drops on purpose: anything else is unmapped (#206). */
export const KNOWN_EVENTS: ReadonlySet<string> = new Set([
  "chat",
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
      return [{ ...base, user: user(d), text, fragments: [{ type: "text", text }] }];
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
