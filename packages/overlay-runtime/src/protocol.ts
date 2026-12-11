// SPDX-License-Identifier: MIT
// The wire contract between the widget origin (#308, server) and the runtime (#309, client): the
// read-only WebSocket frames and the two writable paths (queue resume, store). See README.md.

import type { FieldData } from "./fields.ts";
import type {
  Alert,
  ChatMessage,
  MessageDeletion,
  Platform,
  StreamEvent,
  ViewerStats,
} from "./generated/events.ts";

/** One added copy of a widget, with its own name, settings and URL (#313). */
export interface InstanceInfo {
  id: string;
  name: string;
  widgetId: string;
}
export interface WidgetInfo {
  id: string;
  name: string;
  version: string;
}
/** A connected account per platform. */
export type Channel = Partial<
  Record<Platform, { id?: string; login?: string; displayName?: string }>
>;
export interface Currency {
  code: string;
  symbol: string;
}
/** A goal counted by the core (BRIEF §6, #310). */
export interface Goal {
  id: string;
  title: string;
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
  platforms: Platform[];
  target: number;
  current: number;
  active: boolean;
}
/** Current category and title per platform (#311); the core's `streamInfo` frame as-is. */
export type StreamInfo = Record<string, unknown>;

/** Last frame of a (re)connection: everything before it was replay. */
export interface LoadData {
  instance: InstanceInfo;
  widget?: WidgetInfo;
  /** Media references already resolved by the server (`library:` → `/library/…`). */
  fieldData: FieldData;
  channel: Channel;
  currency: Currency;
  goals?: Goal[];
  streamInfo?: StreamInfo;
}

/** A frame from the widget socket. `replay: true` marks session data sent on connect. */
export type ServerFrame = { replay?: boolean } & (
  | { type: "load"; data: LoadData }
  | { type: "event"; data: StreamEvent }
  | { type: "message"; data: ChatMessage }
  | { type: "delete"; data: MessageDeletion }
  | { type: "stats"; data: ViewerStats }
  /** Sent once when an alert starts on stream; never replayed. */
  | { type: "alert"; data: { alert: Alert; play: number } }
  /** The dashboard skipped the alert with this play. */
  | { type: "skip"; data: { play: number } }
  | { type: "settings"; data: { fieldData: FieldData } }
  | { type: "button"; data: { field: string; value: string } }
  | { type: "kvstore"; data: { key: string; value: unknown } }
  | { type: "goals"; data: Goal[] }
  | { type: "streamInfo"; data: StreamInfo }
  /** The widget was reinstalled or updated: reload the page. */
  | { type: "reload"; data?: undefined }
);

/** WebSocket close code: the instance was deleted, don't reconnect. */
export const CLOSE_GONE = 4404;
/** Valid `HypeDesk.store` keys. */
export const STORE_KEY = /^[A-Za-z0-9_.-]{1,64}$/;

const base = (instanceId: string) => `/w/${encodeURIComponent(instanceId)}`;
export const RUNTIME_PATHS = {
  runtime: "/runtime.js",
  page: (instanceId: string) => `${base(instanceId)}/`,
  ws: (instanceId: string) => `${base(instanceId)}/ws`,
  /** POST `{ play }`, JSON: releases this instance's hold on the alert queue. */
  resume: (instanceId: string) => `${base(instanceId)}/resume`,
  /** GET → 200 JSON value | 404; PUT JSON value → 204. */
  store: (instanceId: string, key: string) => `${base(instanceId)}/store/${key}`,
};
