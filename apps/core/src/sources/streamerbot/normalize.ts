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
  Poll,
  StreamEvent,
  StreamEventType,
  StreamInfoUpdate,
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
      "StreamUpdate",
      "StreamOnline",
      // Polls and predictions (#61); names from @streamerbot/client's events.const.ts.
      "PollCreated",
      "PollUpdated",
      "PollCompleted",
      "PollTerminated",
      "PollArchived",
      "PredictionCreated",
      "PredictionUpdated",
      "PredictionLocked",
      "PredictionCompleted",
      "PredictionCanceled",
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
      "ChannelUpdate",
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

/**
 * Every YouTube event, subscribed while a session is recorded (#264) so nothing of a real live is missed.
 * From @streamerbot/client's events.const.ts, compiled from GetEvents (read 2026-12-08:
 * https://github.com/Streamerbot/client/blob/main/packages/client/src/ws/types/events/events.const.ts).
 * Not the docs-only JewelsGifted/UserTimedout: an unknown name could fail the whole Subscribe.
 */
export const YOUTUBE_ALL = [
  "BetterTTVEmoteAdded",
  "BetterTTVEmoteRemoved",
  "BroadcastAdded",
  "BroadcastEnded",
  "BroadcastMonitoringEnded",
  "BroadcastMonitoringStarted",
  "BroadcastRemoved",
  "BroadcastStarted",
  "BroadcastUpdated",
  "FirstWords",
  "GiftMembershipReceived",
  "MemberMileStone",
  "MembershipGift",
  "Message",
  "MessageDeleted",
  "NewSponsor",
  "NewSponsorOnlyEnded",
  "NewSponsorOnlyStarted",
  "NewSubscriber",
  "PollClosed",
  "PollStarted",
  "PollUpdated",
  "PresentViewers",
  "SevenTVEmoteAdded",
  "SevenTVEmoteRemoved",
  "StatisticsUpdated",
  "SuperChat",
  "SuperSticker",
  "UserBanned",
] as const;

export type Normalized =
  | ChatMessage
  | StreamEvent
  | MessageDeletion
  | ViewerStats
  | StreamInfoUpdate
  | Poll;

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
  displayName: String(u.name || u.login || u.id),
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
    displayName: String(u.name || u.login || u.id),
    // Kick sends profilePicture. Twitch chat payloads carry no picture: it needs Helix (#54, #192).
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
function fragments(parts: Any[] | null = []): MessageFragment[] {
  // `?? []`: a null `parts` is a frame we can still show as empty, not a crash (#512).
  return (parts ?? []).flatMap((p): MessageFragment[] => {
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

function deletion(platform: Platform, d: Any, env: Any): MessageDeletion | undefined {
  const base = {
    platform,
    sourceId: sourceId(platform),
    ...(d.moderator ? { moderator: user(platform, d.moderator) } : {}),
    timestamp: time(d.createdAt, env.timeStamp),
  };
  // EventSub-style frames are snake_case; a frame naming no target is left unmapped (#512).
  const messageId = d.messageId ?? d.message_id;
  if (messageId) return { scope: "message", messageId: `${platform}:${messageId}`, ...base };
  const userId = d.targetUser?.id ?? d.target_user_id ?? d.user_id;
  return userId === undefined ? undefined : { scope: "user", userId: String(userId), ...base };
}

type Mapper = (d: Any, env: Any) => Normalized | undefined;

const text200 = (v: unknown) =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : undefined;
/** Category and title (#311); nothing when the payload has neither. */
function streamInfo(platform: Platform, category: unknown, title: unknown, env: Any, d: Any) {
  const c = text200(category);
  const t = text200(title);
  if (!c && !t) return undefined;
  return {
    platform,
    ...(c ? { category: c } : {}),
    ...(t ? { title: t } : {}),
    updatedAt: time(d.createdAt, env.timeStamp),
  } satisfies StreamInfoUpdate;
}
// Twitch: `status` is the title, `game` the category (StreamOnline capitalizes the game's keys).
// EventSub channel.update names them `title` and `category_name`.
const twitchInfo: Mapper = (d, env) =>
  streamInfo(
    "twitch",
    d.game?.name ?? d.game?.Name ?? d.category_name,
    d.status ?? d.title,
    env,
    d,
  );

const count = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : 0;
};
const at = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : Number.NaN;
  return Number.isNaN(t) ? {} : { endsAt: t };
};
/**
 * Polls and predictions (#61). Synthetic until #92: the shape is EventSub's, as typed in @streamerbot/client
 * (https://github.com/Streamerbot/client/blob/main/packages/client/src/ws/types/events/twitch.types.ts, read
 * 2026-12-15); the docs have no schema. A prediction counts users as votes and Channel Points as points.
 * PollTerminated is typed without data: an end with no id closes the active one (polls/index.ts).
 */
function poll(kind: Poll["kind"], status: Poll["status"], d: Any, env: Any): Poll {
  const list: Any[] = (kind === "poll" ? d.choices : d.outcomes) ?? [];
  const winnerId = kind === "poll" ? d.winningChoice?.id : d.winning_outcome_id;
  return {
    kind,
    platform: "twitch",
    id: String(d.id ?? ""),
    title: String(d.title ?? ""),
    status,
    choices: list.map((c) => ({
      id: String(c.id),
      title: String(c.title ?? ""),
      votes: count(kind === "poll" ? c.votes : c.users),
      points: count(kind === "poll" ? c.channel_points_votes : c.channel_points),
    })),
    ...(winnerId && status === "ended" ? { winnerId: String(winnerId) } : {}),
    ...at(kind === "poll" ? d.ends_at : d.locks_at),
    updatedAt: time(env.timeStamp),
  };
}

/** A finite number from a number or numeric string, else undefined (never NaN, never 0 from null or ""). */
const money = (v: unknown) => {
  const n =
    typeof v === "string" ? Number(v.trim() || Number.NaN) : typeof v === "number" ? v : Number.NaN;
  return Number.isFinite(n) ? n : undefined;
};
/** `{ amount }` from the first candidate that is a number, or nothing: a missing amount is not 0. */
const amount = (...candidates: unknown[]) => {
  const n = candidates.map(money).find((x) => x !== undefined);
  return n === undefined ? {} : { amount: n };
};

// EventSub flattens a user into `<prefix>_id`, `<prefix>_login`, `<prefix>_name` (e.g. `user_login`).
const flat = (d: Any, prefix = "user") => {
  const id = d?.[`${prefix}_id`];
  if (id == null) return undefined;
  return {
    id,
    login: d[`${prefix}_login`],
    name: d[`${prefix}_name`],
    role: id === d.broadcaster_user_id ? 4 : 1,
  };
};
/** The Twitch actor: Streamer.bot's `user` object, else EventSub's flat event or chat-notification user. */
const actor = (d: Any) => d.user ?? flat(d) ?? flat(d, "chatter_user");
const anonymous = (d: Any) => !!(d.anonymous ?? d.is_anonymous ?? d.chatter_is_anonymous);
const recipient = (d: Any) => {
  const r = d.recipient ?? flat(d, "recipient_user") ?? flat(d.sub_gift, "recipient_user");
  return r ? { recipient: user("twitch", r) } : {};
};
// The message is `text` in the docs, a string or `{ text }` in EventSub.
const text = (d: Any) => {
  const t = d.text ?? (typeof d.message === "string" ? d.message : d.message?.text);
  return t ? { message: String(t) } : {};
};
/** EventSub id and time fields where event() reads the documented ones. */
const eventsub = (d: Any) => ({
  ...d,
  messageId: d.messageId ?? d.message_id,
  createdAt: d.createdAt ?? d.followed_at ?? d.message_timestamp,
});

// Kick webhook users (https://docs.kick.com/events/event-types, read 2026-12-07): `user_id`, `username`, `profile_picture`.
const kickUser = (u: Any) =>
  u?.user_id == null
    ? undefined
    : {
        id: u.user_id,
        login: u.channel_slug ?? u.username,
        name: u.username,
        profilePicture: u.profile_picture,
      };
const kickGifter = (d: Any) =>
  (d.isAnonymous ?? d.gifter?.is_anonymous) ? undefined : (d.user ?? kickUser(d.gifter));
const kick = (d: Any) => ({ ...d, timestamp: d.timestamp ?? d.created_at });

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
  // Each Twitch event reads the documented camelCase and the EventSub snake_case Streamer.bot sends
  // (recorded for RewardRedemption in #92; the rest synthetic until a live one arrives, #206).
  "Twitch.Follow": (d, env) =>
    event("twitch", "follow", eventsub(d), env, d.targetUser ?? d.user ?? flat(d)),
  // EventSub channel.subscribe also fires for each gifted sub (user = recipient): GiftSub counts those.
  "Twitch.Sub": (d, env) =>
    d.is_gift === true
      ? undefined
      : event("twitch", "sub", eventsub(d), env, actor(d), { amount: 1 }),
  "Twitch.ReSub": (d, env) =>
    event("twitch", "resub", eventsub(d), env, actor(d), {
      ...amount(d.cumulativeMonths, d.cumulative_months, d.resub?.cumulative_months),
      ...text(d),
    }),
  // A gift bomb also arrives as one GiftSub per recipient: count the bomb, drop the parts.
  "Twitch.GiftSub": (d, env) =>
    d.fromCommunitySubGift || d.community_gift_id || d.sub_gift?.community_gift_id
      ? undefined
      : event("twitch", "giftSub", eventsub(d), env, anonymous(d) ? undefined : actor(d), {
          amount: 1,
          ...recipient(d),
        }),
  "Twitch.GiftBomb": (d, env) =>
    event("twitch", "giftSub", eventsub(d), env, anonymous(d) ? undefined : actor(d), {
      ...amount(d.total, d.community_sub_gift?.total),
    }),
  "Twitch.Cheer": (d, env) =>
    event("twitch", "cheer", eventsub(d), env, anonymous(d) ? undefined : actor(d), {
      ...amount(d.bits, d.cheer?.bits, d.message?.bits),
      ...text(d),
    }),
  "Twitch.Raid": (d, env) =>
    event(
      "twitch",
      "raid",
      eventsub(d),
      env,
      d.raider ?? flat(d, "from_broadcaster_user") ?? flat(d.raid),
      {
        ...amount(d.viewers, d.viewer_count, d.raid?.viewer_count),
      },
    ),
  "Twitch.ChatMessageDeleted": (d, env) => deletion("twitch", d, env),
  "Twitch.UserBanned": (d, env) => deletion("twitch", { ...d, messageId: undefined }, env),
  "Twitch.UserTimedOut": (d, env) => deletion("twitch", { ...d, messageId: undefined }, env),
  // EventSub snake_case, not the camelCase shape in the docs (recorded in #92). amount = cost in points (#203).
  "Twitch.RewardRedemption": (d, env) => {
    return event("twitch", "redemption", { ...d, createdAt: d.redeemed_at }, env, flat(d), {
      ...(typeof d.reward?.cost === "number" ? { amount: d.reward.cost } : {}),
      ...(d.user_input ? { message: String(d.user_input) } : {}),
      ...(d.reward?.id
        ? { reward: { id: String(d.reward.id), title: String(d.reward.title ?? "") } }
        : {}),
    });
  },
  "Twitch.StreamUpdate": twitchInfo,
  "Twitch.StreamOnline": twitchInfo,
  "Twitch.PollCreated": (d, env) => poll("poll", "active", d, env),
  "Twitch.PollUpdated": (d, env) => poll("poll", "active", d, env),
  // EventSub poll.end says how it ended: completed, terminated or archived.
  "Twitch.PollCompleted": (d, env) =>
    poll("poll", d.status === "archived" ? "archived" : "ended", d, env),
  "Twitch.PollTerminated": (d, env) => poll("poll", "ended", d, env),
  "Twitch.PollArchived": (d, env) => poll("poll", "archived", d, env),
  "Twitch.PredictionCreated": (d, env) => poll("prediction", "active", d, env),
  "Twitch.PredictionUpdated": (d, env) => poll("prediction", "active", d, env),
  "Twitch.PredictionLocked": (d, env) => poll("prediction", "locked", d, env),
  "Twitch.PredictionCompleted": (d, env) => poll("prediction", "ended", d, env),
  "Twitch.PredictionCanceled": (d, env) => poll("prediction", "canceled", d, env),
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
  // Kick events also read the snake_case of Kick's webhooks (`subscriber`, `gifter`, `giftees`), in case
  // Streamer.bot passes them through as it does Twitch EventSub (#206).
  "Kick.ChannelUpdate": (d, env) => streamInfo("kick", d.categoryName, d.title, env, d),
  "Kick.Follow": (d, env) => event("kick", "follow", kick(d), env, d.user ?? kickUser(d.follower)),
  "Kick.Subscription": (d, env) =>
    event("kick", "sub", kick(d), env, d.user ?? kickUser(d.subscriber), { amount: 1 }),
  "Kick.Resubscription": (d, env) =>
    event("kick", "resub", kick(d), env, d.user ?? kickUser(d.subscriber), {
      ...amount(d.duration),
    }),
  "Kick.GiftSubscription": (d, env) => {
    // Kick's webhook carries every giftee: count them, name the recipient only when there is one.
    const giftees: Any[] = Array.isArray(d.giftees) ? d.giftees : [];
    const to = d.recipient ?? (giftees.length === 1 ? kickUser(giftees[0]) : undefined);
    return event("kick", "giftSub", kick(d), env, kickGifter(d), {
      amount: giftees.length || 1,
      ...(to ? { recipient: user("kick", to) } : {}),
    });
  },
  // ponytail: assumes Kick doesn't also send one GiftSubscription per recipient; #92 confirms.
  "Kick.MassGiftSubscription": (d, env) =>
    event("kick", "giftSub", kick(d), env, kickGifter(d), {
      ...amount((d.recipients ?? d.giftees)?.length),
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

const keyOf = (env: Any) => `${env?.event?.source}.${env?.event?.type}`;
/** Whether a mapper knows this frame's event. */
export const mapped = (payload: unknown) => Object.hasOwn(MAPPERS, keyOf(payload));

/** One Streamer.bot WebSocket frame → unified items. Non-event frames and unmapped events give `[]`. */
export function normalize(payload: unknown): Normalized[] {
  const env = payload as Any;
  const key = keyOf(env);
  // Own keys only: the frame is untrusted, so "constructor" and friends must not resolve.
  const out = Object.hasOwn(MAPPERS, key) ? MAPPERS[key]?.(env.data ?? {}, env) : undefined;
  return out ? [out] : [];
}
