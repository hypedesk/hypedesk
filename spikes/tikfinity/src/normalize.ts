// SPDX-License-Identifier: AGPL-3.0-only
// Spike #4 — maps real TikTok LIVE events (fixtures/tiktok-direct, tiktok-live-connector shapes) to the unified model
// (BRIEF §4) and lists gaps. TikFinity's own event format could not be captured yet (needs the developer's live).
import { readFileSync, readdirSync } from "node:fs";

type U = { platform: "tiktok"; id: string; login: string; displayName: string; avatarUrl?: string; badges: { id: string; imageUrl?: string; label: string }[]; roles: { broadcaster: boolean; mod: boolean; vip: boolean; subscriber: boolean } };
const gaps = new Set<string>();
const SRC = "tiktok:direct";

function user(u: any, d: any = {}): U {
  const badges = (u?.badgeList ?? [])
    .map((b: any) => ({ id: String(b.sceneType ?? b.displayType), imageUrl: b.image?.image?.urlList?.[0] ?? b.combine?.icon?.urlList?.[0], label: b.combine?.str ?? b.text?.defaultPattern ?? `scene:${b.sceneType}` }))
    .filter((b: any) => b.imageUrl || b.label);
  return {
    platform: "tiktok", id: String(u?.idStr || u?.id), login: u?.displayId ?? u?.uniqueId, displayName: u?.nickname,
    avatarUrl: u?.avatarThumb?.urlList?.[0], badges,
    // Mod flag and subscriber status are in userIdentity on chat messages only.
    roles: { broadcaster: !!d.userIdentity?.isAnchor, mod: !!d.userIdentity?.isModeratorOfAnchor, vip: false, subscriber: !!d.userIdentity?.isSubscriberOfAnchor },
  };
}
// idStr is often "" → fall back to id (see user()).
const t = (d: any) => Number(d?.common?.createTime) || Date.now();
const id = (d: any) => `tiktok:${d?.common?.msgId}`;

const mappers: Record<string, (d: any) => unknown> = {
  chat: (d) => ({ id: id(d), platform: "tiktok", sourceId: SRC, user: user(d.user, d), text: d.content, fragments: [{ type: "text", text: d.content }], timestamp: t(d) }),
  gift: (d) => {
    // Streakable gifts (gift.type === 1) arrive many times while the combo runs; only repeatEnd=1 is final.
    if (d.gift?.type === 1 && !d.repeatEnd) return { dropped: "streak in progress (wait for repeatEnd)" };
    return { id: id(d), platform: "tiktok", sourceId: SRC, type: "tiktokGift", user: user(d.user), amount: (d.gift?.diamondCount ?? 0) * (d.repeatCount || 1), giftName: d.gift?.name, giftImageUrl: d.gift?.image?.urlList?.[0], timestamp: t(d) };
  },
  like: (d) => (gaps.add("like: per-user `count` plus room `total`; the feed should aggregate (e.g. 1 entry per user per 30 s)"),
    { id: id(d), platform: "tiktok", sourceId: SRC, type: "like", user: user(d.user), amount: d.count, timestamp: t(d) }),
  follow: (d) => ({ id: id(d), platform: "tiktok", sourceId: SRC, type: "follow", user: user(d.user), timestamp: t(d) }),
  share: (d) => ({ id: id(d), platform: "tiktok", sourceId: SRC, type: "share", user: user(d.user), timestamp: t(d) }),
  roomUser: (d) => ({ platform: "tiktok", viewers: Number(d.total), updatedAt: t(d) }),
  member: () => (gaps.add("member (viewer joined): no StreamEventType; high volume (99 in 2 min at ~180 viewers) → not in the feed"), { dropped: "join" }),
  imDelete: () => (gaps.add("imDelete (a message was deleted): ChatMessage has `deleted` but needs a delete event in the bus"), { dropped: "delete" }),
  liveIntro: () => ({ dropped: "stream metadata" }),
};

for (const f of readdirSync("fixtures/tiktok-direct").sort()) {
  const { event, data } = JSON.parse(readFileSync(`fixtures/tiktok-direct/${f}`, "utf8"));
  const out: any = mappers[event]?.(data);
  const label = !out ? "no mapper" : out.dropped ? `dropped (${out.dropped})` : "text" in out ? "ChatMessage" : "viewers" in out ? `ViewerStats (${out.viewers})` : `StreamEvent.${out.type}`;
  console.log(`${out ? "OK  " : "--  "} ${event.padEnd(10)} → ${label}`);
  if (process.argv.includes("-v") && out && !out.dropped) console.log(JSON.stringify(out, null, 1));
}
gaps.add("diamonds: amount = diamondCount × repeatCount; currency is TikTok coins, not money");
gaps.add("chat: no emote fragments in WebcastChatMessage `content`; TikTok emotes arrive as a separate `emote` event");
console.log("\nGaps:\n" + [...gaps].map((g) => `  ${g}`).join("\n"));
