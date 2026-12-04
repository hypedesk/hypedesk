// SPDX-License-Identifier: MIT
// What a widget can see and do. The dashboard implements `WidgetHost` on top of the core's
// WebSocket (events) and REST (actions) API, and passes it down with <WidgetHostProvider>.
import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
  useSyncExternalStore,
} from "react";
import type {
  Capabilities,
  ChatMessage,
  ConnectionStatus,
  Message,
  MessageDeletion,
  Platform,
  SourceKind,
  StreamEvent,
  ViewerStats,
} from "./generated/events.ts";

export type Unsubscribe = () => void;

/** Current value plus change notification. `get` and `subscribe` are called unbound. */
export interface Store<T> {
  get(): T;
  subscribe(onChange: () => void): Unsubscribe;
}

export interface SourceState {
  /** e.g. "twitch:streamerbot" */
  id: string;
  platform: Platform;
  kind: SourceKind;
  status: ConnectionStatus;
  /** Why the status is what it is, as a message code to translate (BRIEF §4). */
  detail?: Message;
  capabilities: Capabilities;
  /** Reason for each disabled capability, as a message code to translate. */
  unsupported?: Partial<Record<keyof Capabilities, Message>>;
  /** The account the source is connected as (the streamer's own channel), once known. */
  account?: { login: string; displayName?: string };
}

/**
 * Actions are addressed by platform; the core picks the source and applies rate limits.
 * They reject when no connected source on that platform has the capability.
 */
export interface WidgetActions {
  sendMessage(m: { platform: Platform; text: string; replyToId?: string }): Promise<void>;
  /** Unified id: `<platform>:<nativeId>`. */
  deleteMessage(messageId: string): Promise<void>;
  timeout(t: {
    platform: Platform;
    userId: string;
    seconds: number;
    reason?: string;
  }): Promise<void>;
  ban(b: { platform: Platform; userId: string; reason?: string }): Promise<void>;
  updateStreamInfo(i: { platforms: Platform[]; title?: string; category?: string }): Promise<void>;
  /** Manual reconnect of one source (`SourceState.id`): disconnect, then connect. */
  reconnect(sourceId: string): Promise<void>;
}

/** How an item reached the widget. */
export interface Delivery {
  /**
   * True when the item is part of the session replay sent on (re)connect, not live. Alert-like
   * widgets must not fire sounds or animations for it.
   */
  replay: boolean;
}

export interface WidgetHost {
  onMessage(cb: (m: ChatMessage, d?: Delivery) => void): Unsubscribe;
  onEvent(cb: (e: StreamEvent, d?: Delivery) => void): Unsubscribe;
  onDelete(cb: (d: MessageDeletion) => void): Unsubscribe;
  /** Latest stats, one entry per platform. */
  stats: Store<readonly ViewerStats[]>;
  sources: Store<readonly SourceState[]>;
  actions: WidgetActions;
}

const HostContext = createContext<WidgetHost | null>(null);

export function WidgetHostProvider({ host, children }: { host: WidgetHost; children?: ReactNode }) {
  return createElement(HostContext.Provider, { value: host }, children);
}

function useHost(): WidgetHost {
  const host = useContext(HostContext);
  if (!host) throw new Error("HypeDesk widget hooks must be used inside <WidgetHostProvider>");
  return host;
}

function useStream<T>(
  on: (cb: (v: T, d?: Delivery) => void) => Unsubscribe,
  cb: (v: T, d?: Delivery) => void,
) {
  const handler = useEffectEvent(cb);
  useEffect(() => on((...args) => handler(...args)), [on]);
}

/** Calls `cb` for every chat message from every source. Filter by platform in the widget. */
export const useChatMessages = (cb: (m: ChatMessage, d?: Delivery) => void) =>
  useStream(useHost().onMessage, cb);
export const useStreamEvents = (cb: (e: StreamEvent, d?: Delivery) => void) =>
  useStream(useHost().onEvent, cb);
/** Hide or strike through the matching messages (by message id, or every message of a user). */
export const useMessageDeletions = (cb: (d: MessageDeletion) => void) =>
  useStream(useHost().onDelete, cb);

const useStore = <T>(store: Store<T>) => useSyncExternalStore(store.subscribe, store.get);
export const useViewerStats = () => useStore(useHost().stats);
export const useSourceStatus = () => useStore(useHost().sources);
export const useWidgetActions = () => useHost().actions;
