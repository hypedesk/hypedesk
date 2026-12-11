// SPDX-License-Identifier: MIT
// Core frames → `onEventReceived` listeners (BRIEF §6 "Overlay widgets", #307): the conventional
// listeners authors already know, plus our multiplatform `hypedesk:*` ones. The payload shapes are
// ours; only the listener names follow the convention. See README.md.

import type { FieldData } from "./fields.ts";
import type {
  Alert,
  ChatMessage,
  MessageDeletion,
  Platform,
  StreamEvent,
  StreamInfo,
} from "./generated/events.ts";
import type { Goal } from "./protocol.ts";

/** A core frame the runtime turns into listeners. */
export type Frame =
  | { type: "event"; data: StreamEvent }
  | { type: "message"; data: ChatMessage }
  | { type: "delete"; data: MessageDeletion }
  | { type: "alert"; data: Alert }
  | { type: "skip" }
  | { type: "settings"; data: { fieldData: FieldData } }
  | { type: "button"; data: { field: string; value: string } }
  | { type: "kvstore"; data: { key: string; value: unknown } }
  | { type: "goals"; data: Goal[] }
  | { type: "streamInfo"; data: StreamInfo };

/** `follower-latest`, `raid-latest`: who, on which platform; `amount` = raid viewers. */
export interface LatestEvent {
  platform: Platform;
  /** Display name; "" when anonymous. */
  name: string;
  amount?: number;
  message?: string;
}
/** `subscriber-latest`: `amount` = months, or the gift count. */
export interface SubscriberEvent extends LatestEvent {
  gifted: boolean;
  /** A gift without a single recipient (community gift): `name` is the gifter. */
  bulkGifted: boolean;
  /** The gifter of a single gift (`name` is the recipient). */
  sender?: string;
}
/** `cheer-latest` (bits), `tip-latest` (money, `currency` when known), `kicks-latest` (Kicks). */
export interface AmountEvent extends LatestEvent {
  amount: number;
  currency?: string;
  giftName?: string;
}
/** `message`: one chat message, flattened for simple widgets. */
export interface MessageEvent {
  data: {
    msgId: string;
    userId: string;
    nick: string;
    displayName: string;
    displayColor?: string;
    platform: Platform;
    text: string;
    time: number;
    badges: { type: string; url?: string; description: string }[];
    emotes: { name: string; url: string }[];
  };
}

export type ListenerEvent =
  | { listener: "follower-latest" | "raid-latest"; event: LatestEvent }
  | { listener: "subscriber-latest"; event: SubscriberEvent }
  | { listener: "cheer-latest" | "tip-latest" | "kicks-latest"; event: AmountEvent }
  | { listener: "message"; event: MessageEvent }
  | { listener: "delete-message"; event: { msgId: string } }
  | { listener: "delete-messages"; event: { userId: string } }
  | { listener: "hypedesk:event"; event: StreamEvent }
  | { listener: "hypedesk:message"; event: ChatMessage }
  | { listener: "hypedesk:alert"; event: Alert }
  | { listener: "event:skip"; event: Record<string, never> }
  /** `field`: the button's field name; `value`: its value. */
  | { listener: "widget-button"; event: { field: string; value: string } }
  | { listener: "kvstore:update"; event: { data: { key: string; value: unknown } } }
  | { listener: "hypedesk:goals"; event: Goal[] }
  | { listener: "hypedesk:streamInfo"; event: StreamInfo }
  /** The instance's settings changed live; `fieldData` is the new full set. */
  | { listener: "hypedesk:settings"; event: { fieldData: FieldData } };

const CONVENTIONAL: Partial<Record<StreamEvent["type"], ListenerEvent["listener"]>> = {
  follow: "follower-latest",
  sub: "subscriber-latest",
  resub: "subscriber-latest",
  membership: "subscriber-latest",
  giftSub: "subscriber-latest",
  giftMembership: "subscriber-latest",
  cheer: "cheer-latest",
  donation: "tip-latest",
  superChat: "tip-latest",
  raid: "raid-latest",
  kicksGift: "kicks-latest",
};

function conventional(e: StreamEvent): ListenerEvent | undefined {
  const listener = CONVENTIONAL[e.type];
  if (!listener) return undefined;
  const base = {
    platform: e.platform,
    name: e.user?.displayName ?? "",
    ...(e.amount !== undefined && { amount: e.amount }),
    ...(e.message !== undefined && { message: e.message }),
  };
  if (listener === "subscriber-latest") {
    if (e.type !== "giftSub" && e.type !== "giftMembership")
      return { listener, event: { ...base, gifted: false, bulkGifted: false } };
    if (!e.recipient) return { listener, event: { ...base, gifted: true, bulkGifted: true } };
    return {
      listener,
      event: {
        ...base,
        name: e.recipient.displayName,
        gifted: true,
        bulkGifted: false,
        ...(e.user && { sender: e.user.displayName }),
      },
    };
  }
  if (listener === "follower-latest" || listener === "raid-latest")
    return { listener, event: base };
  return {
    listener,
    event: {
      ...base,
      amount: e.amount ?? 0,
      ...(e.currency !== undefined && { currency: e.currency }),
      ...(e.giftName !== undefined && { giftName: e.giftName }),
    },
  } as ListenerEvent;
}

function message(m: ChatMessage): MessageEvent {
  const emotes = new Map<string, string>();
  for (const f of m.fragments) if (f.type === "emote") emotes.set(f.name, f.imageUrl);
  return {
    data: {
      msgId: m.id,
      userId: m.user.id,
      nick: m.user.login,
      displayName: m.user.displayName,
      ...(m.user.color !== undefined && { displayColor: m.user.color }),
      platform: m.platform,
      text: m.text,
      time: m.timestamp,
      badges: m.user.badges.map((b) => ({
        type: b.id.split("/")[0] ?? b.id,
        ...(b.imageUrl !== undefined && { url: b.imageUrl }),
        description: b.label,
      })),
      emotes: [...emotes].map(([name, url]) => ({ name, url })),
    },
  };
}

/** The listeners a frame dispatches, in order: the conventional one first, then `hypedesk:*`. */
export function toListeners(frame: Frame): ListenerEvent[] {
  switch (frame.type) {
    case "event": {
      const c = conventional(frame.data);
      return [...(c ? [c] : []), { listener: "hypedesk:event", event: frame.data }];
    }
    case "message":
      return [
        { listener: "message", event: message(frame.data) },
        { listener: "hypedesk:message", event: frame.data },
      ];
    case "delete":
      return frame.data.scope === "message"
        ? [{ listener: "delete-message", event: { msgId: frame.data.messageId } }]
        : [{ listener: "delete-messages", event: { userId: frame.data.userId } }];
    case "alert":
      return [{ listener: "hypedesk:alert", event: frame.data }];
    case "skip":
      return [{ listener: "event:skip", event: {} }];
    case "settings":
      return [{ listener: "hypedesk:settings", event: frame.data }];
    case "button":
      return [{ listener: "widget-button", event: frame.data }];
    case "kvstore":
      return [{ listener: "kvstore:update", event: { data: frame.data } }];
    case "goals":
      return [{ listener: "hypedesk:goals", event: frame.data }];
    case "streamInfo":
      return [{ listener: "hypedesk:streamInfo", event: frame.data }];
  }
}
