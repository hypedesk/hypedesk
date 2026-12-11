// SPDX-License-Identifier: MIT
// Session data for `onWidgetLoad` and `onSessionUpdate`, built in the page from the replay sent on
// connect and the live frames after it (BRIEF §6: replay becomes session data, never new alerts).
import type {
  ChatMessage,
  MessageDeletion,
  Platform,
  StreamEvent,
  StreamInfo,
  ViewerStats,
} from "./generated/events.ts";
import type { Goal } from "./protocol.ts";

export type Metric =
  | "follows"
  | "subs"
  | "bits"
  | "likes"
  | "diamonds"
  | "gifts"
  | "donations"
  | "kicks"
  | "raids"
  | "shares";
/** The metrics a top supporter is ranked by; `subs` counts gifted subs. */
export type TopMetric = "bits" | "diamonds" | "donations" | "kicks" | "subs";
export interface Supporter {
  name: string;
  platform: Platform;
  amount: number;
}

export interface SessionData {
  /** Since the session started, all platforms summed. `donations` adds amounts as sent (mixed currencies). */
  totals: Record<Metric, number>;
  top: Partial<Record<TopMetric, Supporter>>;
  /** Latest viewer count per platform. */
  viewers: Partial<Record<Platform, ViewerStats>>;
  goals: Goal[];
  streamInfo?: StreamInfo;
}

const RECENTS_MAX = 25;
const MESSAGES_MAX = 50;
const ZERO = (): Record<Metric, number> => ({
  follows: 0,
  subs: 0,
  bits: 0,
  likes: 0,
  diamonds: 0,
  gifts: 0,
  donations: 0,
  kicks: 0,
  raids: 0,
  shares: 0,
});

/** What an event adds: [metric, amount] and the metric its user is ranked by. */
function count(e: StreamEvent): [Metric, number, TopMetric?][] {
  const amount = e.amount ?? 0;
  switch (e.type) {
    case "follow":
      return [["follows", 1]];
    case "sub":
    case "resub":
    case "membership":
      return [["subs", 1]];
    case "giftSub":
    case "giftMembership":
      return [["subs", e.amount ?? 1, "subs"]];
    case "cheer":
      return [["bits", amount, "bits"]];
    case "tiktokGift":
      return [
        ["diamonds", amount, "diamonds"],
        ["gifts", 1],
      ];
    case "like":
      return [["likes", amount]];
    case "donation":
    case "superChat":
      return [["donations", amount, "donations"]];
    case "kicksGift":
      return [["kicks", amount, "kicks"]];
    case "raid":
      return [["raids", 1]];
    case "share":
      return [["shares", 1]];
    case "redemption":
      return [];
  }
}

export function createSessionData() {
  const seen = new Set<string>();
  let totals = ZERO();
  const sums = new Map<string, Supporter>();
  const top: SessionData["top"] = {};
  const viewers: SessionData["viewers"] = {};
  let goals: Goal[] = [];
  let info: StreamInfo | undefined;
  const recents: StreamEvent[] = [];
  let messages: ChatMessage[] = [];

  return {
    /** Adds an event; false when it was seen before (replays repeat events). */
    event(e: StreamEvent): boolean {
      const key = `${e.platform}|${e.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      recents.unshift(e);
      recents.length = Math.min(recents.length, RECENTS_MAX);
      for (const [metric, amount, ranked] of count(e)) {
        totals = { ...totals, [metric]: totals[metric] + amount };
        if (!ranked || !e.user) continue;
        const id = `${ranked}|${e.platform}|${e.user.id}`;
        const sum = {
          name: e.user.displayName,
          platform: e.platform,
          amount: (sums.get(id)?.amount ?? 0) + amount,
        };
        sums.set(id, sum);
        if (sum.amount > (top[ranked]?.amount ?? 0)) top[ranked] = sum;
      }
      return true;
    },
    /** Keeps the last chat messages, so a chat widget can show them after a (re)load. */
    message(m: ChatMessage) {
      if (messages.some((x) => x.platform === m.platform && x.id === m.id)) return;
      messages.push(m);
      if (messages.length > MESSAGES_MAX) messages = messages.slice(-MESSAGES_MAX);
    },
    delete(d: MessageDeletion) {
      messages = messages.filter((m) =>
        d.scope === "message"
          ? m.id !== d.messageId
          : !(m.platform === d.platform && m.user?.id === d.userId),
      );
    },
    stats(s: ViewerStats) {
      viewers[s.platform] = s;
    },
    goals(g: Goal[]) {
      goals = g;
    },
    streamInfo(s: StreamInfo) {
      info = s;
    },
    data: (): SessionData => ({
      totals,
      top: { ...top },
      viewers: { ...viewers },
      goals,
      ...(info && { streamInfo: info }),
    }),
    /** The last chat messages still on screen, oldest first. */
    messages: () => [...messages],
    /** The last events, newest first. */
    recents: () => [...recents],
  };
}
