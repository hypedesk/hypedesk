// SPDX-License-Identifier: AGPL-3.0-only
// Spike #2 — synthetic fixtures for events that could not be recorded yet (Streamer.bot's "Test Trigger" does not
// broadcast over the WebSocket). Shapes follow the JSON Schemas on docs.streamer.bot/api/websocket/events/* (read
// 2026-12-01). Every file is marked "_synthetic": true; replace with real recordings when available.
import { mkdirSync, writeFileSync } from "node:fs";

const ts = "2026-12-01T18:30:00.000Z";
const tUser = (n: number, extra = {}) => ({ id: String(200000 + n), login: `viewer${n}`, name: `Viewer${n}`, type: "twitch", role: 1, badges: [], color: "#1E90FF", subscribed: false, subscriptionTier: null, monthsSubscribed: 0, ...extra });
const tBase = (n: number) => ({ id: String(200000 + n), login: `viewer${n}`, name: `Viewer${n}`, type: "twitch" });
const broadcaster = { id: "100001", login: "streamer", name: "Streamer", type: "twitch" };
const shared = { broadcaster, isInSharedChat: false, isSharedChatHost: false, isFromSharedChatGuest: false, createdAt: ts, isTest: false };
const kUser = (n: number) => ({ id: String(300000 + n), login: `kviewer${n}`, name: `KViewer${n}`, type: "kick", profilePicture: null, role: 1, isSubscribed: false });
const yUser = (n: number) => ({ id: `UC${"x".repeat(20)}${n}`, login: `yviewer${n}`, name: `YViewer${n}`, type: "youtube", url: null, profileImageUrl: null, isOwner: false, isModerator: false, isSponsor: false, isVerified: false });
const kSub = { subscribedAt: ts, expiresAt: "2027-01-01T18:30:00.000Z", isTest: false };
const yBase = { eventId: "LCC.synthetic", publishedAt: ts, broadcast: null, isTest: false };

const fixtures: Record<string, unknown> = {
  "Twitch.Follow": { ...shared, targetUser: tBase(1), followedAt: ts },
  "Twitch.Sub": { user: tUser(2), messageId: "syn-sub", systemMessage: "Viewer2 subscribed at Tier 1.", ...shared, subTier: "1000", isPrime: false, durationMonths: 1 },
  "Twitch.ReSub": { text: "6 months!", parts: [{ type: "text", text: "6 months!" }], user: tUser(3, { subscribed: true, monthsSubscribed: 6 }), messageId: "syn-resub", systemMessage: "Viewer3 subscribed at Tier 1. They've subscribed for 6 months!", ...shared, cumulativeMonths: 6, durationMonths: 1, streakMonths: 6, subTier: "1000", isPrime: false, isGift: false, gifterIsAnonymous: null, gifter: null },
  "Twitch.GiftSub": { user: tUser(4), messageId: "syn-giftsub", systemMessage: "Viewer4 gifted a Tier 1 sub to Viewer5!", ...shared, durationMonths: 1, cumlativeTotal: 3, recipient: tBase(5), subTier: "1000", communityGiftId: null, fromCommunitySubGift: false, randomCommunitySubGift: false, communitySubGiftCount: 0, communitySubGiftCumulativeTotal: 0 },
  "Twitch.GiftBomb": { user: tUser(6), messageId: "syn-giftbomb", systemMessage: "Viewer6 is gifting 5 Tier 1 Subs!", ...shared, id: "syn-community-1", total: 5, cumulativeTotal: 25, subTier: "1000", recipients: [7, 8, 9, 10, 11].map(tBase) },
  "Twitch.Cheer": { user: tUser(12), messageId: "syn-cheer", meta: { isTest: false, internal: false, firstMessage: false, firstMessageTimestamp: ts, returningChatter: false, isHighlighted: false, isMe: false, isCustomReward: false }, anonymous: false, text: "Cheer100 gg", emotes: [], parts: [{ type: "cheer", text: "Cheer100" }, { type: "text", text: " gg" }], isReply: false, reply: null, sharedChatSource: null, ...shared, bits: 100, cheerEmotes: [{ Type: "Twitch", Name: "Cheer", StartIndex: 0, EndIndex: 7, ImageUrl: "https://example.invalid/cheer100.gif", Bits: 100, Color: "#9c3ee8" }] },
  "Twitch.Raid": { isInSharedChat: false, isSharedChatHost: false, isFromSharedChatGuest: false, createdAt: ts, isTest: false, raider: tBase(13), viewers: 42 },
  "Kick.Follow": { user: kUser(1), timestamp: ts },
  "Kick.Subscription": { user: kUser(2), duration: 1, ...kSub },
  "Kick.Resubscription": { user: kUser(3), duration: 4, ...kSub },
  "Kick.GiftSubscription": { isAnonymous: false, user: kUser(4), recipient: kUser(5), ...kSub },
  "Kick.MassGiftSubscription": { isAnonymous: false, user: kUser(6), recipients: [7, 8, 9].map(kUser), ...kSub },
  "YouTube.Message": { message: "hola desde YouTube", meta: { internal: false, FirstMessage: true, FirstMessageTimestamp: ts, ReturningChatter: false }, emotes: [], parts: [{ type: "text", text: "hola desde YouTube" }], user: yUser(1), ...yBase },
  "YouTube.SuperChat": { user: yUser(2), ...yBase, message: "great stream", currencyCode: "USD", microAmount: 5000000, decimalAmount: 5.0, amount: "$5.00", tier: 2 },
  "YouTube.NewSponsor": { user: yUser(3), ...yBase, levelName: "Member", isUpgrade: false },
  "YouTube.MembershipGift": { user: yUser(4), ...yBase, count: 5, tier: "Member" },
  // Kick.KicksGifted: docs say "No Schema Available" → no synthetic fixture; must be recorded live.
};

mkdirSync("fixtures/synthetic", { recursive: true });
for (const [key, data] of Object.entries(fixtures)) {
  const [source, type] = key.split(".");
  writeFileSync(`fixtures/synthetic/${key}.json`, JSON.stringify({ _synthetic: true, timeStamp: ts, event: { source, type }, data }, null, 2) + "\n");
}
console.log(`${Object.keys(fixtures).length} synthetic fixtures written`);
