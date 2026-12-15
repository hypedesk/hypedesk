// SPDX-License-Identifier: MIT
// Generated from the @hypedesk/shared JSON Schemas by scripts/gen-schemas.ts. Do not edit.
export type Alert = {
  id: string;
  /** The event the alert is for (raw stripped). Merged gift bombs sum `amount`; like milestones carry the milestone reached. */
  event: {
    id: string;
    platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
    sourceId: string;
    type:
      | "follow"
      | "sub"
      | "resub"
      | "giftSub"
      | "cheer"
      | "raid"
      | "tiktokGift"
      | "like"
      | "share"
      | "superChat"
      | "membership"
      | "giftMembership"
      | "kicksGift"
      | "donation"
      | "redemption";
    /** The actor (gifter, cheerer, raider…); absent for anonymous gifts. */
    user?: {
      platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
      id: string;
      login: string;
      displayName: string;
      avatarUrl?: string;
      color?: string;
      badges: {
        id: string;
        imageUrl?: string;
        label: string;
      }[];
      roles: {
        broadcaster: boolean;
        mod: boolean;
        vip: boolean;
        subscriber: boolean;
      };
    };
    /** Single gift recipient (Twitch GiftSub, Kick GiftSubscription). */
    recipient?: {
      platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
      id: string;
      login: string;
      displayName: string;
      avatarUrl?: string;
      color?: string;
      badges: {
        id: string;
        imageUrl?: string;
        label: string;
      }[];
      roles: {
        broadcaster: boolean;
        mod: boolean;
        vip: boolean;
        subscriber: boolean;
      };
    };
    /** Bits, diamonds, sub/gift count, raid viewers, months, likes, money… */
    amount?: number;
    currency?: string;
    message?: string;
    giftName?: string;
    giftImageUrl?: string;
    /** Payment service behind a donation (e.g. "kofi", "streamelements"). */
    service?: string;
    /** Channel point reward behind a redemption. */
    reward?: {
      id: string;
      title: string;
    };
    /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
    timestamp: number;
    raw?: unknown;
  };
  /** Queued again from the history. */
  replay?: boolean;
  /** A test alert fired from the app (#281), not a real event. */
  test?: boolean;
};
export type AlertConfig = {
  /** Event types that alert, per platform. `like` turns on the like milestones (never per like). */
  types: {
    twitch: (
      | "follow"
      | "sub"
      | "resub"
      | "giftSub"
      | "cheer"
      | "raid"
      | "tiktokGift"
      | "like"
      | "share"
      | "superChat"
      | "membership"
      | "giftMembership"
      | "kicksGift"
      | "donation"
      | "redemption"
    )[];
    kick: (
      | "follow"
      | "sub"
      | "resub"
      | "giftSub"
      | "cheer"
      | "raid"
      | "tiktokGift"
      | "like"
      | "share"
      | "superChat"
      | "membership"
      | "giftMembership"
      | "kicksGift"
      | "donation"
      | "redemption"
    )[];
    tiktok: (
      | "follow"
      | "sub"
      | "resub"
      | "giftSub"
      | "cheer"
      | "raid"
      | "tiktokGift"
      | "like"
      | "share"
      | "superChat"
      | "membership"
      | "giftMembership"
      | "kicksGift"
      | "donation"
      | "redemption"
    )[];
    youtube: (
      | "follow"
      | "sub"
      | "resub"
      | "giftSub"
      | "cheer"
      | "raid"
      | "tiktokGift"
      | "like"
      | "share"
      | "superChat"
      | "membership"
      | "giftMembership"
      | "kicksGift"
      | "donation"
      | "redemption"
    )[];
    donations: (
      | "follow"
      | "sub"
      | "resub"
      | "giftSub"
      | "cheer"
      | "raid"
      | "tiktokGift"
      | "like"
      | "share"
      | "superChat"
      | "membership"
      | "giftMembership"
      | "kicksGift"
      | "donation"
      | "redemption"
    )[];
  };
  /** TikTok gifts worth fewer diamonds don't alert. */
  minDiamonds: number;
  /** Alert every N likes per platform in the session; 0 = never. */
  likeMilestone: number;
  /** How long one alert stays on screen, in ms. */
  durationMs: number;
  /** Gift subs and gift memberships from the same user within this window become one alert. */
  mergeMs: number;
};
export type AlertState = {
  paused: boolean;
  current?: {
    alert: {
      id: string;
      /** The event the alert is for (raw stripped). Merged gift bombs sum `amount`; like milestones carry the milestone reached. */
      event: {
        id: string;
        platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
        sourceId: string;
        type:
          | "follow"
          | "sub"
          | "resub"
          | "giftSub"
          | "cheer"
          | "raid"
          | "tiktokGift"
          | "like"
          | "share"
          | "superChat"
          | "membership"
          | "giftMembership"
          | "kicksGift"
          | "donation"
          | "redemption";
        /** The actor (gifter, cheerer, raider…); absent for anonymous gifts. */
        user?: {
          platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
          id: string;
          login: string;
          displayName: string;
          avatarUrl?: string;
          color?: string;
          badges: {
            id: string;
            imageUrl?: string;
            label: string;
          }[];
          roles: {
            broadcaster: boolean;
            mod: boolean;
            vip: boolean;
            subscriber: boolean;
          };
        };
        /** Single gift recipient (Twitch GiftSub, Kick GiftSubscription). */
        recipient?: {
          platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
          id: string;
          login: string;
          displayName: string;
          avatarUrl?: string;
          color?: string;
          badges: {
            id: string;
            imageUrl?: string;
            label: string;
          }[];
          roles: {
            broadcaster: boolean;
            mod: boolean;
            vip: boolean;
            subscriber: boolean;
          };
        };
        /** Bits, diamonds, sub/gift count, raid viewers, months, likes, money… */
        amount?: number;
        currency?: string;
        message?: string;
        giftName?: string;
        giftImageUrl?: string;
        /** Payment service behind a donation (e.g. "kofi", "streamelements"). */
        service?: string;
        /** Channel point reward behind a redemption. */
        reward?: {
          id: string;
          title: string;
        };
        /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
        timestamp: number;
        raw?: unknown;
      };
      /** Queued again from the history. */
      replay?: boolean;
      /** A test alert fired from the app (#281), not a real event. */
      test?: boolean;
    };
    /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
    startedAt: number;
    /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
    endsAt: number;
    /** Increases on every play, so a replay of the same alert restarts it. */
    play: number;
  };
  queue: {
    id: string;
    /** The event the alert is for (raw stripped). Merged gift bombs sum `amount`; like milestones carry the milestone reached. */
    event: {
      id: string;
      platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
      sourceId: string;
      type:
        | "follow"
        | "sub"
        | "resub"
        | "giftSub"
        | "cheer"
        | "raid"
        | "tiktokGift"
        | "like"
        | "share"
        | "superChat"
        | "membership"
        | "giftMembership"
        | "kicksGift"
        | "donation"
        | "redemption";
      /** The actor (gifter, cheerer, raider…); absent for anonymous gifts. */
      user?: {
        platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
        id: string;
        login: string;
        displayName: string;
        avatarUrl?: string;
        color?: string;
        badges: {
          id: string;
          imageUrl?: string;
          label: string;
        }[];
        roles: {
          broadcaster: boolean;
          mod: boolean;
          vip: boolean;
          subscriber: boolean;
        };
      };
      /** Single gift recipient (Twitch GiftSub, Kick GiftSubscription). */
      recipient?: {
        platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
        id: string;
        login: string;
        displayName: string;
        avatarUrl?: string;
        color?: string;
        badges: {
          id: string;
          imageUrl?: string;
          label: string;
        }[];
        roles: {
          broadcaster: boolean;
          mod: boolean;
          vip: boolean;
          subscriber: boolean;
        };
      };
      /** Bits, diamonds, sub/gift count, raid viewers, months, likes, money… */
      amount?: number;
      currency?: string;
      message?: string;
      giftName?: string;
      giftImageUrl?: string;
      /** Payment service behind a donation (e.g. "kofi", "streamelements"). */
      service?: string;
      /** Channel point reward behind a redemption. */
      reward?: {
        id: string;
        title: string;
      };
      /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
      timestamp: number;
      raw?: unknown;
    };
    /** Queued again from the history. */
    replay?: boolean;
    /** A test alert fired from the app (#281), not a real event. */
    test?: boolean;
  }[];
  /** Played alerts of the session, newest first. */
  history: {
    id: string;
    /** The event the alert is for (raw stripped). Merged gift bombs sum `amount`; like milestones carry the milestone reached. */
    event: {
      id: string;
      platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
      sourceId: string;
      type:
        | "follow"
        | "sub"
        | "resub"
        | "giftSub"
        | "cheer"
        | "raid"
        | "tiktokGift"
        | "like"
        | "share"
        | "superChat"
        | "membership"
        | "giftMembership"
        | "kicksGift"
        | "donation"
        | "redemption";
      /** The actor (gifter, cheerer, raider…); absent for anonymous gifts. */
      user?: {
        platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
        id: string;
        login: string;
        displayName: string;
        avatarUrl?: string;
        color?: string;
        badges: {
          id: string;
          imageUrl?: string;
          label: string;
        }[];
        roles: {
          broadcaster: boolean;
          mod: boolean;
          vip: boolean;
          subscriber: boolean;
        };
      };
      /** Single gift recipient (Twitch GiftSub, Kick GiftSubscription). */
      recipient?: {
        platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
        id: string;
        login: string;
        displayName: string;
        avatarUrl?: string;
        color?: string;
        badges: {
          id: string;
          imageUrl?: string;
          label: string;
        }[];
        roles: {
          broadcaster: boolean;
          mod: boolean;
          vip: boolean;
          subscriber: boolean;
        };
      };
      /** Bits, diamonds, sub/gift count, raid viewers, months, likes, money… */
      amount?: number;
      currency?: string;
      message?: string;
      giftName?: string;
      giftImageUrl?: string;
      /** Payment service behind a donation (e.g. "kofi", "streamelements"). */
      service?: string;
      /** Channel point reward behind a redemption. */
      reward?: {
        id: string;
        title: string;
      };
      /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
      timestamp: number;
      raw?: unknown;
    };
    /** Queued again from the history. */
    replay?: boolean;
    /** A test alert fired from the app (#281), not a real event. */
    test?: boolean;
  }[];
};
export type Capabilities = {
  readChat: boolean;
  readEvents: boolean;
  viewerCount: boolean;
  sendMessage: boolean;
  replyMessage: boolean;
  deleteMessage: boolean;
  timeout: boolean;
  ban: boolean;
  updateStreamInfo: boolean;
  polls: boolean;
};
export type ChatMessage = {
  /** `<platform>:<nativeId>` */
  id: string;
  platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
  sourceId: string;
  user: {
    platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
    id: string;
    login: string;
    displayName: string;
    avatarUrl?: string;
    color?: string;
    badges: {
      id: string;
      imageUrl?: string;
      label: string;
    }[];
    roles: {
      broadcaster: boolean;
      mod: boolean;
      vip: boolean;
      subscriber: boolean;
    };
  };
  text: string;
  fragments: (
    | {
        type: "text";
        text: string;
      }
    | {
        type: "emote";
        name: string;
        imageUrl: string;
        provider: "native" | "7tv" | "bttv" | "ffz";
      }
    | {
        type: "mention";
        login: string;
      }
  )[];
  /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
  timestamp: number;
  isFirstMessage?: boolean;
  isHighlighted?: boolean;
  replyTo?: {
    id: string;
    login: string;
    text: string;
  };
  deleted?: boolean;
  raw?: unknown;
};
export const connectionStatusValues = [
  "disconnected",
  "connecting",
  "connected",
  "reconnecting",
  "error",
] as const;
export type ConnectionStatus = (typeof connectionStatusValues)[number];
export type Goal = {
  id: string;
  title: string;
  /** What counts. follows, raids: one per event. subs: subs, resubs and memberships count 1, gifted ones their count. gifts: gifted subs and memberships by count, one per TikTok gift. bits, likes, diamonds, kicks: the event amount. donations: donation and Super Chat amounts, currencies not converted. manual: only REST adjusts. */
  metric:
    | "follows"
    | "subs"
    | "bits"
    | "likes"
    | "diamonds"
    | "gifts"
    | "donations"
    | "kicks"
    | "raids"
    | "manual";
  /** Platforms whose events count; empty = every platform. */
  platforms: ("twitch" | "kick" | "tiktok" | "youtube" | "donations")[];
  target: number;
  current: number;
  /** Inactive goals keep their value and stop counting. */
  active: boolean;
};
export const goalMetricValues = [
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
] as const;
export type GoalMetric = (typeof goalMetricValues)[number];
export const mainPlatformValues = ["twitch", "kick", "tiktok"] as const;
export type MainPlatform = (typeof mainPlatformValues)[number];
export type Message = {
  /** Stable code, e.g. `source.notConnected`. */
  code: string;
  params?: Record<string, string | number>;
};
export type MessageDeletion =
  | {
      scope: "message";
      /** Unified id: `<platform>:<nativeId>` */
      messageId: string;
      platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
      sourceId: string;
      moderator?: {
        platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
        id: string;
        login: string;
        displayName: string;
        avatarUrl?: string;
        color?: string;
        badges: {
          id: string;
          imageUrl?: string;
          label: string;
        }[];
        roles: {
          broadcaster: boolean;
          mod: boolean;
          vip: boolean;
          subscriber: boolean;
        };
      };
      /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
      timestamp: number;
    }
  | {
      scope: "user";
      /** UnifiedUser.id */
      userId: string;
      platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
      sourceId: string;
      moderator?: {
        platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
        id: string;
        login: string;
        displayName: string;
        avatarUrl?: string;
        color?: string;
        badges: {
          id: string;
          imageUrl?: string;
          label: string;
        }[];
        roles: {
          broadcaster: boolean;
          mod: boolean;
          vip: boolean;
          subscriber: boolean;
        };
      };
      /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
      timestamp: number;
    };
export type MessageFragment =
  | {
      type: "text";
      text: string;
    }
  | {
      type: "emote";
      name: string;
      imageUrl: string;
      provider: "native" | "7tv" | "bttv" | "ffz";
    }
  | {
      type: "mention";
      login: string;
    };
export const platformValues = ["twitch", "kick", "tiktok", "youtube", "donations"] as const;
export type Platform = (typeof platformValues)[number];
export type Poll = {
  kind: "poll" | "prediction";
  platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
  id: string;
  title: string;
  /** locked: a prediction that takes no more votes. ended: a poll that finished or was ended, a resolved prediction. archived: a poll removed from view. */
  status: "active" | "locked" | "ended" | "canceled" | "archived";
  choices: {
    id: string;
    title: string;
    votes: number;
    points: number;
  }[];
  winnerId?: string;
  /** Unix ms when voting ends (a poll) or locks (a prediction). */
  endsAt?: number;
  /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
  updatedAt: number;
};
export type PollAction =
  | {
      op: "pollCreate";
      title: string;
      choices: string[];
      /** Seconds. */
      duration: number;
      /** Extra votes for Channel Points; 0 or absent = off. */
      pointsPerVote?: number;
    }
  | {
      op: "pollTerminate" | "pollArchive";
      id: string;
    }
  | {
      op: "predictionCreate";
      title: string;
      choices: string[];
      /** Prediction window, seconds. */
      duration: number;
    }
  | {
      op: "predictionLock" | "predictionCancel";
      id: string;
    }
  | {
      op: "predictionResolve";
      id: string;
      winningId: string;
    };
export type PollState = {
  poll?: {
    kind: "poll" | "prediction";
    platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
    id: string;
    title: string;
    /** locked: a prediction that takes no more votes. ended: a poll that finished or was ended, a resolved prediction. archived: a poll removed from view. */
    status: "active" | "locked" | "ended" | "canceled" | "archived";
    choices: {
      id: string;
      title: string;
      votes: number;
      points: number;
    }[];
    winnerId?: string;
    /** Unix ms when voting ends (a poll) or locks (a prediction). */
    endsAt?: number;
    /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
    updatedAt: number;
  };
  prediction?: {
    kind: "poll" | "prediction";
    platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
    id: string;
    title: string;
    /** locked: a prediction that takes no more votes. ended: a poll that finished or was ended, a resolved prediction. archived: a poll removed from view. */
    status: "active" | "locked" | "ended" | "canceled" | "archived";
    choices: {
      id: string;
      title: string;
      votes: number;
      points: number;
    }[];
    winnerId?: string;
    /** Unix ms when voting ends (a poll) or locks (a prediction). */
    endsAt?: number;
    /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
    updatedAt: number;
  };
};
export const sourceKindValues = ["streamerbot", "tikfinity", "direct"] as const;
export type SourceKind = (typeof sourceKindValues)[number];
export type StreamEvent = {
  id: string;
  platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
  sourceId: string;
  type:
    | "follow"
    | "sub"
    | "resub"
    | "giftSub"
    | "cheer"
    | "raid"
    | "tiktokGift"
    | "like"
    | "share"
    | "superChat"
    | "membership"
    | "giftMembership"
    | "kicksGift"
    | "donation"
    | "redemption";
  /** The actor (gifter, cheerer, raider…); absent for anonymous gifts. */
  user?: {
    platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
    id: string;
    login: string;
    displayName: string;
    avatarUrl?: string;
    color?: string;
    badges: {
      id: string;
      imageUrl?: string;
      label: string;
    }[];
    roles: {
      broadcaster: boolean;
      mod: boolean;
      vip: boolean;
      subscriber: boolean;
    };
  };
  /** Single gift recipient (Twitch GiftSub, Kick GiftSubscription). */
  recipient?: {
    platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
    id: string;
    login: string;
    displayName: string;
    avatarUrl?: string;
    color?: string;
    badges: {
      id: string;
      imageUrl?: string;
      label: string;
    }[];
    roles: {
      broadcaster: boolean;
      mod: boolean;
      vip: boolean;
      subscriber: boolean;
    };
  };
  /** Bits, diamonds, sub/gift count, raid viewers, months, likes, money… */
  amount?: number;
  currency?: string;
  message?: string;
  giftName?: string;
  giftImageUrl?: string;
  /** Payment service behind a donation (e.g. "kofi", "streamelements"). */
  service?: string;
  /** Channel point reward behind a redemption. */
  reward?: {
    id: string;
    title: string;
  };
  /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
  timestamp: number;
  raw?: unknown;
};
export const streamEventTypeValues = [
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
] as const;
export type StreamEventType = (typeof streamEventTypeValues)[number];
export type StreamInfo = {
  /** Resolved game: the override, else the main platform's category, else the most recent other one. */
  game?: string;
  /** Resolved title, in the same order. */
  title?: string;
  mainPlatform: "twitch" | "kick" | "tiktok";
  /** Set by hand in the dashboard or REST; wins until cleared. */
  override?: {
    game?: string;
    title?: string;
  };
  /** Last known category and title per platform. */
  platforms: {
    twitch?: {
      /** Category or game set on the platform. */
      category?: string;
      title?: string;
      /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
      updatedAt: number;
    };
    kick?: {
      /** Category or game set on the platform. */
      category?: string;
      title?: string;
      /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
      updatedAt: number;
    };
    tiktok?: {
      /** Category or game set on the platform. */
      category?: string;
      title?: string;
      /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
      updatedAt: number;
    };
  };
};
export type StreamInfoOverride = {
  game?: string;
  title?: string;
};
export type StreamInfoUpdate = {
  platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
  /** Category or game set on the platform. */
  category?: string;
  title?: string;
  /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
  updatedAt: number;
};
export type UnifiedUser = {
  platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
  id: string;
  login: string;
  displayName: string;
  avatarUrl?: string;
  color?: string;
  badges: {
    id: string;
    imageUrl?: string;
    label: string;
  }[];
  roles: {
    broadcaster: boolean;
    mod: boolean;
    vip: boolean;
    subscriber: boolean;
  };
};
export type ViewerStats = {
  platform: "twitch" | "kick" | "tiktok" | "youtube" | "donations";
  viewers: number;
  /** Unix time in ms: the platform's time when the payload has one, otherwise the receive time (Kick chat has none). */
  updatedAt: number;
  /** Unix ms when the stream started; absent if the platform doesn't report it */
  startedAt?: number;
};
