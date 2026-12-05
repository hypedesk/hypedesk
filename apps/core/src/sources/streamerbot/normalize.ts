// SPDX-License-Identifier: AGPL-3.0-only
// Streamer.bot event payloads → unified model (BRIEF §4). Built against recorded payloads, not the docs,
// which don't match them (spike #2).
// Kick (#28): chat is recorded; events are synthetic until #92, and KicksGifted has no documented schema.
// YouTube (#29): all synthetic until #92, from https://docs.streamer.bot/api/websocket/events/youtube
// (read 2026-12-03; field names only, the examples are placeholders).
// Donations (#30): all synthetic until #92. The WebSocket docs show "No Schema Available" for every donation
// event, so field names follow the trigger variables at https://docs.streamer.bot/api/triggers (read 2026-12-03).
import type {
  ChatMessage,
  MessageDeletion,
  MessageFragment,
  Platform,
  StreamEvent,
  StreamEventType,
  UnifiedUser,
  ViewerStats,
} from "@hypedesk/shared";

/** Explicit subscriptions per platform. Never "*": it includes global mouse input (spike #2). */
export const EVENTS = {
  twitch: {
    Twitch: [
      "ChatMessage",
      "Follow",
      "Sub",
      "ReSub",
      "GiftSub",
      "GiftBomb",
      "Cheer",
      "Raid",
      "ChatMessageDeleted",
      "UserBanned",
      "UserTimedOut",
      "RewardRedemption",
    ],
  },
  // Not Kick.FirstWords: Streamer.bot's per-session first message duplicates the chat message (spike #2).
  kick: {
    Kick: [
      "ChatMessage",
      "Follow",
      "Subscription",
      "Resubscription",
      "GiftSubscription",
      "MassGiftSubscription",
      "KicksGifted",
    ],
  },
  // Not GiftMembershipReceived (one per recipient: MembershipGift counts them) nor FirstWords (spike #2).
  // Not MessageDeleted: no documented schema. UserBanned/UserTimedout, SuperSticker: their own issue.
  youtube: {
    YouTube: ["Message", "SuperChat", "NewSponsor", "MembershipGift", "StatisticsUpdated"],
  },
  // One-off money only. Not merch, shop orders, Ko-fi/Patreon subscriptions, TreatStream treats (no amount)
  // nor Throne (wishlist gifts, missing from GetEvents in @streamerbot/client's events.const.ts).
  donations: {
    StreamElements: ["Tip"],
    Streamlabs: ["Donation", "CharityDonation"],
    Kofi: ["Donation"],
    TipeeeStream: ["Donation"],
    DonorDrive: ["Donation"],
    Fourthwall: ["Donation"],
    Pallygg: ["CampaignTip"],
  },
} as const satisfies Partial<Record<Platform, Record<string, readonly string[]>>>;
export type StreamerbotPlatform = keyof typeof EVENTS;

export type Normalized = ChatMessage | StreamEvent | MessageDeletion | ViewerStats;

// biome-ignore lint/suspicious/noExplicitAny: upstream payloads are untyped by nature
type Any = any;

const sourceId = (p: Platform) => `${p}:streamerbot`;

const time = (...candidates: unknown[]) => {
  for (const c of candidates) {
    const t = typeof c === "string" ? Date.parse(c) : Number.NaN;
    if (!Number.isNaN(t)) return t;
  }
  return Date.now();
};

const PROVIDERS = [
  [/7tv/i, "7tv"],
  [/bttv|betterttv/i, "bttv"],
  [/ffz|frankerfacez/i, "ffz"],
] as const;
const provider = (source = "") => PROVIDERS.find(([re]) => re.test(source))?.[1] ?? "native";

// YouTube users carry flags instead of a role; logins are @handles.
const youtubeUser = (u: Any): UnifiedUser => ({
  platform: "youtube",
  id: String(u.id),
  login: String(u.login ?? "")
    .replace(/^@/, "")
    .toLowerCase(),
  displayName: u.name ?? u.login,
  ...(u.profileImageUrl ? { avatarUrl: u.profileImageUrl } : {}),
  badges: [],
  roles: {
    broadcaster: !!u.isOwner,
    mod: !!(u.isOwner || u.isModerator),
    vip: false,
    subscriber: !!u.isSponsor,
  },
});

// Streamer.bot role: 1 viewer, 2 VIP, 3 moderator, 4 broadcaster (Twitch and Kick alike).
function user(platform: Platform, u: Any): UnifiedUser {
  if (platform === "youtube") return youtubeUser(u);
  const role = Number(u.role ?? 1);
  return {
    platform,
    id: String(u.id),
    login: String(u.login ?? "").toLowerCase(),
    displayName: u.name ?? u.login,
    ...(u.profilePicture ? { avatarUrl: u.profilePicture } : {}),
    ...(u.color ? { color: u.color } : {}),
    badges: (u.badges ?? []).map((b: Any) => ({
      id: b.id ?? `${b.name}/${b.version}`,
      imageUrl: b.imageUrl,
      label: b.name,
    })),
    roles: {
      broadcaster: role === 4,
      mod: role >= 3,
      vip: role === 2,
      subscriber: !!(u.subscribed ?? u.isSubscribed),
    },
  };
}

// No platform sends mention parts through Streamer.bot: split @login out of text ourselves (spike #2).
function fragments(parts: Any[] = []): MessageFragment[] {
  return parts.flatMap((p): MessageFragment[] => {
    if (p.type === "emote")
      return [{ type: "emote", name: p.text, imageUrl: p.imageUrl, provider: provider(p.source) }];
    return String(p.text ?? "")
      .split(/(@\w+)/)
      .filter(Boolean)
      .map((t) =>
        t.startsWith("@")
          ? { type: "mention", login: t.slice(1).toLowerCase() }
          : { type: "text", text: t },
      );
  });
}

function event(
  platform: Platform,
  type: StreamEventType,
  d: Any,
  env: Any,
  actor: Any,
  rest: Partial<StreamEvent> = {},
): StreamEvent {
  // Kick events carry `timestamp` (follow) or `subscribedAt` (subs) instead of `createdAt`.
  const timestamp = time(d.createdAt, d.timestamp, d.subscribedAt, env.timeStamp);
  const u = actor ? user(platform, actor) : undefined;
  // Follow, Raid and every Kick event have no native id (spike #2): synthesize one from type + user + time.
  const native = d.messageId ?? d.id ?? `${type}-${u?.id ?? "anon"}-${timestamp}`;
  return {
    id: `${platform}:${native}`,
    platform,
    sourceId: sourceId(platform),
    type,
    ...(u ? { user: u } : {}),
    timestamp,
    ...rest,
  };
}

function deletion(platform: Platform, d: Any, env: Any): MessageDeletion {
  const base = {
    platform,
    sourceId: sourceId(platform),
    ...(d.moderator ? { moderator: user(platform, d.moderator) } : {}),
    timestamp: time(d.createdAt, env.timeStamp),
  };
  return d.messageId
    ? { scope: "message", messageId: `${platform}:${d.messageId}`, ...base }
    : { scope: "user", userId: String(d.targetUser.id), ...base };
}

type Mapper = (d: Any, env: Any) => Normalized | undefined;

// YouTube ids and times live in `eventId` and `publishedAt`.
const youtube = (
  type: StreamEventType,
  d: Any,
  env: Any,
  actor: Any,
  rest?: Partial<StreamEvent>,
) =>
  event(
    "youtube",
    type,
    { ...d, messageId: d.eventId, createdAt: d.publishedAt },
    env,
    actor,
    rest,
  );

const MAPPERS: Record<string, Mapper> = {
  "Twitch.ChatMessage": (d, env) => ({
    id: `twitch:${d.messageId}`,
    platform: "twitch",
    sourceId: sourceId("twitch"),
    user: user("twitch", d.user),
    text: d.text,
    fragments: fragments(d.parts),
    timestamp: time(d.meta?.createdAt, d.createdAt, env.timeStamp),
    isFirstMessage: !!d.meta?.firstMessage,
    isHighlighted: !!d.meta?.isHighlighted,
    ...(d.isReply && d.reply
      ? {
          replyTo: {
            id: `twitch:${d.reply.msgId}`,
            login: d.reply.userLogin,
            text: d.reply.msgBody,
          },
        }
      : {}),
  }),
  "Twitch.Follow": (d, env) => event("twitch", "follow", d, env, d.targetUser ?? d.user),
  "Twitch.Sub": (d, env) => event("twitch", "sub", d, env, d.user, { amount: 1 }),
  "Twitch.ReSub": (d, env) =>
    event("twitch", "resub", d, env, d.user, {
      amount: d.cumulativeMonths,
      ...(d.text ? { message: d.text } : {}),
    }),
  // A gift bomb also arrives as one GiftSub per recipient: count the bomb, drop the parts.
  "Twitch.GiftSub": (d, env) =>
    d.fromCommunitySubGift
      ? undefined
      : event("twitch", "giftSub", d, env, d.anonymous ? undefined : d.user, {
          amount: 1,
          ...(d.recipient ? { recipient: user("twitch", d.recipient) } : {}),
        }),
  "Twitch.GiftBomb": (d, env) =>
    event("twitch", "giftSub", d, env, d.anonymous ? undefined : d.user, { amount: d.total }),
  "Twitch.Cheer": (d, env) =>
    event("twitch", "cheer", d, env, d.anonymous ? undefined : d.user, {
      amount: d.bits,
      ...(d.text ? { message: d.text } : {}),
    }),
  "Twitch.Raid": (d, env) => event("twitch", "raid", d, env, d.raider, { amount: d.viewers }),
  "Twitch.ChatMessageDeleted": (d, env) => deletion("twitch", d, env),
  "Twitch.UserBanned": (d, env) => deletion("twitch", { ...d, messageId: undefined }, env),
  "Twitch.UserTimedOut": (d, env) => deletion("twitch", { ...d, messageId: undefined }, env),
  // EventSub snake_case, not the camelCase shape in the docs (recorded in #92). amount = cost in points (#203).
  "Twitch.RewardRedemption": (d, env) => {
    const redeemer = {
      id: d.user_id,
      login: d.user_login,
      name: d.user_name,
      role: d.user_id && d.user_id === d.broadcaster_user_id ? 4 : 1,
    };
    return event("twitch", "redemption", { ...d, createdAt: d.redeemed_at }, env, redeemer, {
      ...(typeof d.reward?.cost === "number" ? { amount: d.reward.cost } : {}),
      ...(d.user_input ? { message: String(d.user_input) } : {}),
      ...(d.reward?.id
        ? { reward: { id: String(d.reward.id), title: String(d.reward.title ?? "") } }
        : {}),
    });
  },
  // Not mapped: Twitch.FirstWord duplicates the chat message; other events wait for their issue.

  // Kick chat has no platform timestamp and no first-ever flag (spike #2): time it at reception.
  "Kick.ChatMessage": (d, env) => ({
    id: `kick:${d.messageId}`,
    platform: "kick",
    sourceId: sourceId("kick"),
    user: user("kick", d.user),
    text: d.text,
    fragments: fragments(d.parts),
    timestamp: time(env.timeStamp),
  }),
  "Kick.Follow": (d, env) => event("kick", "follow", d, env, d.user),
  "Kick.Subscription": (d, env) => event("kick", "sub", d, env, d.user, { amount: 1 }),
  "Kick.Resubscription": (d, env) => event("kick", "resub", d, env, d.user, { amount: d.duration }),
  "Kick.GiftSubscription": (d, env) =>
    event("kick", "giftSub", d, env, d.isAnonymous ? undefined : d.user, {
      amount: 1,
      ...(d.recipient ? { recipient: user("kick", d.recipient) } : {}),
    }),
  // ponytail: assumes Kick doesn't also send one GiftSubscription per recipient; #92 confirms.
  "Kick.MassGiftSubscription": (d, env) =>
    event("kick", "giftSub", d, env, d.isAnonymous ? undefined : d.user, {
      amount: d.recipients?.length ?? 0,
    }),
  // No documented schema: `gift.*` follows Kick's kicks.gifted webhook; flat fields as a fallback (#92).
  "Kick.KicksGifted": (d, env) => {
    const message = d.gift?.message ?? d.message;
    const giftName = d.gift?.name ?? d.giftName;
    const amount = Number(d.gift?.amount ?? d.amount ?? d.kicks);
    return event("kick", "kicksGift", d, env, d.isAnonymous ? undefined : d.user, {
      ...(Number.isFinite(amount) ? { amount } : {}),
      ...(message ? { message } : {}),
      ...(giftName ? { giftName } : {}),
    });
  },

  // Not isFirstMessage: meta.FirstMessage is Streamer.bot's own tracking, not a platform flag.
  "YouTube.Message": (d, env) => ({
    // eventId is documented as nullable: fall back to user + time like id-less events.
    id: `youtube:${d.eventId ?? `msg-${d.user?.id}-${time(d.publishedAt, env.timeStamp)}`}`,
    platform: "youtube",
    sourceId: sourceId("youtube"),
    user: user("youtube", d.user),
    text: d.message ?? "",
    fragments: d.parts?.length ? fragments(d.parts) : fragments([{ text: d.message }]),
    timestamp: time(d.publishedAt, env.timeStamp),
  }),
  "YouTube.SuperChat": (d, env) => {
    // No amount fields → omit `amount`: NaN would make zod reject the whole event.
    const amount = Number(d.decimalAmount ?? d.microAmount / 1e6);
    return youtube("superChat", d, env, d.user, {
      ...(Number.isFinite(amount) ? { amount } : {}),
      ...(d.currencyCode ? { currency: d.currencyCode } : {}),
      ...(d.message ? { message: d.message } : {}),
    });
  },
  "YouTube.NewSponsor": (d, env) => youtube("membership", d, env, d.user, { amount: 1 }),
  "YouTube.MembershipGift": (d, env) =>
    youtube("giftMembership", d, env, d.user, { amount: d.count }),
  "YouTube.StatisticsUpdated": (d, env) =>
    Number.isInteger(d.concurrentViewers)
      ? { platform: "youtube", viewers: d.concurrentViewers, updatedAt: time(env.timeStamp) }
      : undefined,
};

const first = (d: Any, keys: string[]) => keys.map((k) => d[k]).find((v) => v != null && v !== "");
/** A finite number from a number or numeric string, else undefined (never NaN, never 0 from null or ""). */
const money = (v: unknown) => {
  const n =
    typeof v === "string" ? Number(v.trim() || Number.NaN) : typeof v === "number" ? v : Number.NaN;
  return Number.isFinite(n) ? n : undefined;
};

// `service` is the Streamer.bot event source, lowercased: "kofi", "streamelements"… (BRIEF §4, #30).
function donation(source: string, d: Any, env: Any): StreamEvent {
  const service = source.toLowerCase();
  const name = first(d, ["username", "from", "name", "displayName", "tipDisplayName", "donorName"]);
  const cents = money(first(d, ["tipGrossAmountInCents"]));
  const amount =
    money(first(d, ["amount", "donorAmount", "tipGrossAmount"])) ??
    (cents === undefined ? undefined : cents / 100);
  const currency = first(d, ["currency", "currencyCode"]);
  // Ko-fi donors can mark their message private.
  const message =
    d.isPublic === false ? undefined : first(d, ["message", "donorMessage", "tipMessage"]);
  const avatarUrl = first(d, ["avatar", "avatarUrl", "donorAvatarUrl"]);
  const anonymous = !!(d.isAnonymous ?? d.donorIsAnonymous);
  const donor: UnifiedUser | undefined =
    anonymous || !name
      ? undefined
      : {
          platform: "donations",
          id: `${service}:${String(name).toLowerCase()}`,
          login: String(name).toLowerCase(),
          displayName: String(name),
          ...(avatarUrl ? { avatarUrl: String(avatarUrl) } : {}),
          badges: [],
          roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
        };
  const timestamp = time(d.createdAt, d.timestamp, env.timeStamp);
  const native =
    first(d, ["id", "messageId", "donationId", "tipId", "tipeeeStreamId"]) ??
    `${donor?.login ?? "anon"}-${timestamp}`;
  return {
    id: `donations:${service}:${native}`,
    platform: "donations",
    sourceId: sourceId("donations"),
    type: "donation",
    service,
    ...(donor ? { user: donor } : {}),
    timestamp,
    ...(amount === undefined ? {} : { amount }),
    ...(currency ? { currency: String(currency) } : {}),
    ...(message ? { message: String(message) } : {}),
  };
}

for (const [source, types] of Object.entries(EVENTS.donations))
  for (const type of types) MAPPERS[`${source}.${type}`] = (d, env) => donation(source, d, env);

/** One Streamer.bot WebSocket frame → unified items. Non-event frames and unmapped events give `[]`. */
export function normalize(payload: unknown): Normalized[] {
  const env = payload as Any;
  const key = `${env?.event?.source}.${env?.event?.type}`;
  // Own keys only: the frame is untrusted, so "constructor" and friends must not resolve.
  const out = Object.hasOwn(MAPPERS, key) ? MAPPERS[key]?.(env.data ?? {}, env) : undefined;
  return out ? [out] : [];
}
