// SPDX-License-Identifier: AGPL-3.0-only
// Unified event model (BRIEF §4). Every source normalizes into these shapes.
import { z } from "zod";

export const Platform = z.enum(["twitch", "kick", "tiktok", "youtube", "donations"]);
export type Platform = z.infer<typeof Platform>;

export const SourceKind = z.enum(["streamerbot", "tikfinity", "direct"]);
export type SourceKind = z.infer<typeof SourceKind>;

export const ConnectionStatus = z.enum([
  "disconnected",
  "connecting",
  "connected",
  "reconnecting",
  "error",
]);
export type ConnectionStatus = z.infer<typeof ConnectionStatus>;

export const Capabilities = z.object({
  readChat: z.boolean(),
  readEvents: z.boolean(),
  viewerCount: z.boolean(),
  sendMessage: z.boolean(),
  replyMessage: z.boolean(),
  deleteMessage: z.boolean(),
  timeout: z.boolean(),
  ban: z.boolean(),
  updateStreamInfo: z.boolean(),
  polls: z.boolean(),
});
export type Capabilities = z.infer<typeof Capabilities>;

const timestamp = z.number().int().nonnegative().meta({
  description:
    "Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none).",
});

// Raw upstream payload, kept only in debug mode to record fixtures.
const raw = z.unknown().optional();

export const UnifiedUser = z.object({
  platform: Platform,
  id: z.string(),
  login: z.string(),
  displayName: z.string(),
  avatarUrl: z.string().optional(),
  color: z.string().optional(),
  badges: z.array(z.object({ id: z.string(), imageUrl: z.string().optional(), label: z.string() })),
  roles: z.object({
    broadcaster: z.boolean(),
    mod: z.boolean(),
    vip: z.boolean(),
    subscriber: z.boolean(),
  }),
});
export type UnifiedUser = z.infer<typeof UnifiedUser>;

export const MessageFragment = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({
    type: z.literal("emote"),
    name: z.string(),
    imageUrl: z.string(),
    provider: z.enum(["native", "7tv", "bttv", "ffz"]),
  }),
  z.object({ type: z.literal("mention"), login: z.string() }),
]);
export type MessageFragment = z.infer<typeof MessageFragment>;

export const ChatMessage = z.object({
  id: z.string().meta({ description: "`<platform>:<nativeId>`" }),
  platform: Platform,
  sourceId: z.string(),
  user: UnifiedUser,
  text: z.string(),
  fragments: z.array(MessageFragment),
  timestamp,
  isFirstMessage: z.boolean().optional(),
  isHighlighted: z.boolean().optional(),
  replyTo: z.object({ id: z.string(), login: z.string(), text: z.string() }).optional(),
  deleted: z.boolean().optional(),
  raw,
});
export type ChatMessage = z.infer<typeof ChatMessage>;

export const StreamEventType = z.enum([
  "follow",
  "sub",
  "resub",
  "giftSub",
  "cheer",
  "raid",
  "tiktokGift",
  "like",
  "share",
  "superChat",
  "membership",
  "giftMembership",
  "kicksGift",
  "donation",
  "redemption",
]);
export type StreamEventType = z.infer<typeof StreamEventType>;

export const StreamEvent = z.object({
  id: z.string(),
  platform: Platform,
  sourceId: z.string(),
  type: StreamEventType,
  user: UnifiedUser.optional().meta({
    description: "The actor (gifter, cheerer, raider…); absent for anonymous gifts.",
  }),
  recipient: UnifiedUser.optional().meta({
    description: "Single gift recipient (Twitch GiftSub, Kick GiftSubscription).",
  }),
  amount: z.number().optional().meta({
    description: "Bits, diamonds, sub/gift count, raid viewers, months, likes, money…",
  }),
  currency: z.string().optional(),
  message: z.string().optional(),
  giftName: z.string().optional(),
  giftImageUrl: z.string().optional(),
  service: z.string().optional().meta({
    description: 'Payment service behind a donation (e.g. "kofi", "streamelements").',
  }),
  reward: z
    .object({ id: z.string(), title: z.string() })
    .optional()
    .meta({ description: "Channel point reward behind a redemption." }),
  timestamp,
  raw,
});
export type StreamEvent = z.infer<typeof StreamEvent>;

// Messages removed by a moderator or the platform. The bus sets `deleted: true` on the matching
// ChatMessage(s): one message, or every message of a user (TikTok imDelete, Twitch ban/timeout).
const deletion = {
  platform: Platform,
  sourceId: z.string(),
  moderator: UnifiedUser.optional(),
  timestamp,
};
export const MessageDeletion = z.discriminatedUnion("scope", [
  z.object({
    scope: z.literal("message"),
    messageId: z.string().meta({ description: "Unified id: `<platform>:<nativeId>`" }),
    ...deletion,
  }),
  z.object({
    scope: z.literal("user"),
    userId: z.string().meta({ description: "UnifiedUser.id" }),
    ...deletion,
  }),
]);
export type MessageDeletion = z.infer<typeof MessageDeletion>;

export const ViewerStats = z.object({
  platform: Platform,
  viewers: z.number().int().nonnegative(),
  updatedAt: timestamp,
  startedAt: z.number().int().nonnegative().optional().meta({
    description: "Unix ms when the stream started; absent if the platform doesn't report it",
  }),
});
export type ViewerStats = z.infer<typeof ViewerStats>;

// User-facing text as a stable code plus parameters (BRIEF §4, #181). The UI translates the code;
// the codes are listed in messages.ts.
export const Message = z.object({
  code: z.string().meta({ description: "Stable code, e.g. `source.notConnected`." }),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});
export type Message = z.infer<typeof Message>;

// Alert queue (#59). The core owns the queue; the dashboard widget and every overlay read the
// same state from the `alerts` frame on /api/ws.
const alertTypes = z.array(StreamEventType);
export const AlertConfig = z.object({
  types: z
    .object({
      twitch: alertTypes,
      kick: alertTypes,
      tiktok: alertTypes,
      youtube: alertTypes,
      donations: alertTypes,
    } satisfies Record<Platform, typeof alertTypes>)
    .meta({
      description:
        "Event types that alert, per platform. `like` turns on the like milestones (never per like).",
    }),
  minDiamonds: z.number().int().nonnegative().meta({
    description: "TikTok gifts worth fewer diamonds don't alert.",
  }),
  likeMilestone: z.number().int().nonnegative().meta({
    description: "Alert every N likes per platform in the session; 0 = never.",
  }),
  durationMs: z.number().int().min(1000).max(60_000).meta({
    description: "How long one alert stays on screen, in ms.",
  }),
  mergeMs: z.number().int().nonnegative().max(30_000).meta({
    description:
      "Gift subs and gift memberships from the same user within this window become one alert.",
  }),
});
export type AlertConfig = z.infer<typeof AlertConfig>;

export const Alert = z.object({
  id: z.string(),
  event: StreamEvent.meta({
    description:
      "The event the alert is for (raw stripped). Merged gift bombs sum `amount`; like milestones carry the milestone reached.",
  }),
  replay: z.boolean().optional().meta({ description: "Queued again from the history." }),
  test: z
    .boolean()
    .optional()
    .meta({ description: "A test alert fired from the app (#281), not a real event." }),
});
export type Alert = z.infer<typeof Alert>;

export const AlertState = z.object({
  paused: z.boolean(),
  current: z
    .object({
      alert: Alert,
      startedAt: timestamp,
      endsAt: timestamp,
      play: z.number().int().nonnegative().meta({
        description: "Increases on every play, so a replay of the same alert restarts it.",
      }),
    })
    .optional(),
  queue: z.array(Alert),
  history: z.array(Alert).meta({ description: "Played alerts of the session, newest first." }),
});
export type AlertState = z.infer<typeof AlertState>;

// Stream info (#311): the category and title set on each platform, and the game and title overlay
// widgets show (`streamInfo` frame on /api/ws, `hypedesk:streamInfo` in overlay widgets).
const infoText = z.string().trim().min(1).max(200);
export const StreamInfoUpdate = z.object({
  platform: Platform,
  category: infoText.optional().meta({ description: "Category or game set on the platform." }),
  title: infoText.optional(),
  updatedAt: timestamp,
});
export type StreamInfoUpdate = z.infer<typeof StreamInfoUpdate>;

/** Platforms that can be the main one: the ones whose category is the game. */
export const MainPlatform = z.enum(["twitch", "kick", "tiktok"]);
export type MainPlatform = z.infer<typeof MainPlatform>;

export const StreamInfoOverride = z.object({
  game: infoText.optional(),
  title: infoText.optional(),
});
export type StreamInfoOverride = z.infer<typeof StreamInfoOverride>;

const platformInfo = StreamInfoUpdate.omit({ platform: true });
export const StreamInfo = z.object({
  game: z.string().optional().meta({
    description:
      "Resolved game: the override, else the main platform's category, else the most recent other one.",
  }),
  title: z.string().optional().meta({ description: "Resolved title, in the same order." }),
  mainPlatform: MainPlatform,
  override: StreamInfoOverride.optional().meta({
    description: "Set by hand in the dashboard or REST; wins until cleared.",
  }),
  platforms: z
    .object({
      twitch: platformInfo.optional(),
      kick: platformInfo.optional(),
      tiktok: platformInfo.optional(),
    })
    .meta({ description: "Last known category and title per platform." }),
});
export type StreamInfo = z.infer<typeof StreamInfo>;

// Goals (#310, BRIEF §6): counted by the core from deduplicated bus events, stored in SQLite, sent as
// the `goals` frame on /api/ws and as `hypedesk:goals` to overlay widgets.
export const GoalMetric = z.enum([
  "follows",
  "subs",
  "bits",
  "likes",
  "diamonds",
  "gifts",
  "donations",
  "kicks",
  "raids",
  "manual",
]);
export type GoalMetric = z.infer<typeof GoalMetric>;

export const Goal = z.object({
  id: z.string(),
  title: z.string().trim().min(1).max(100),
  metric: GoalMetric.meta({
    description:
      "What counts. follows, raids: one per event. subs: subs, resubs and memberships count 1, gifted ones their count. gifts: gifted subs and memberships by count, one per TikTok gift. bits, likes, diamonds, kicks: the event amount. donations: donation and Super Chat amounts, currencies not converted. manual: only REST adjusts.",
  }),
  platforms: z
    .array(Platform)
    .meta({ description: "Platforms whose events count; empty = every platform." }),
  target: z.number().positive(),
  current: z.number().nonnegative(),
  active: z.boolean().meta({ description: "Inactive goals keep their value and stop counting." }),
});
export type Goal = z.infer<typeof Goal>;

// Polls and predictions (#61): the active one of each kind per the read source, as the `polls` frame on
// /api/ws. A prediction's `votes` are the users who predicted and its `points` the Channel Points spent.
export const Poll = z.object({
  kind: z.enum(["poll", "prediction"]),
  platform: Platform,
  id: z.string(),
  title: z.string(),
  status: z.enum(["active", "locked", "ended", "canceled", "archived"]).meta({
    description:
      "locked: a prediction that takes no more votes. ended: a poll that finished or was ended, a resolved prediction. archived: a poll removed from view.",
  }),
  choices: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      votes: z.number().int().nonnegative(),
      points: z.number().int().nonnegative(),
    }),
  ),
  winnerId: z.string().optional(),
  endsAt: z.number().int().nonnegative().optional().meta({
    description: "Unix ms when voting ends (a poll) or locks (a prediction).",
  }),
  updatedAt: timestamp,
});
export type Poll = z.infer<typeof Poll>;

export const PollState = z.object({ poll: Poll.optional(), prediction: Poll.optional() });
export type PollState = z.infer<typeof PollState>;

// Twitch Helix limits (https://dev.twitch.tv/docs/api/reference/#create-poll, #create-prediction).
// Choices are sent to the action pack one per line, so a line break is not allowed in one.
const choice = z
  .string()
  .trim()
  .min(1)
  .max(25)
  .refine((c) => !/[\r\n]/.test(c), "one line");
export const PollAction = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("pollCreate"),
    title: z.string().trim().min(1).max(60),
    choices: z.array(choice).min(2).max(5),
    duration: z.number().int().min(15).max(1800).meta({ description: "Seconds." }),
    pointsPerVote: z.number().int().min(0).max(1_000_000).optional().meta({
      description: "Extra votes for Channel Points; 0 or absent = off.",
    }),
  }),
  z.object({ op: z.enum(["pollTerminate", "pollArchive"]), id: z.string().min(1) }),
  z.object({
    op: z.literal("predictionCreate"),
    title: z.string().trim().min(1).max(45),
    choices: z.array(choice).min(2).max(10),
    duration: z
      .number()
      .int()
      .min(1)
      .max(1800)
      .meta({ description: "Prediction window, seconds." }),
  }),
  z.object({ op: z.enum(["predictionLock", "predictionCancel"]), id: z.string().min(1) }),
  z.object({
    op: z.literal("predictionResolve"),
    id: z.string().min(1),
    winningId: z.string().min(1),
  }),
]);
export type PollAction = z.infer<typeof PollAction>;
