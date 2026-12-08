// SPDX-License-Identifier: MIT
// In-memory WidgetHost for tests (`@hypedesk/widget-sdk/testing`): what the dashboard implements
// against the core. Widget authors and the dashboard use it to test widgets without a core.
import type {
  ChatMessage,
  MessageDeletion,
  SourceState,
  StreamEvent,
  ViewerStats,
  WidgetHost,
} from "./index.ts";

function store<T>(value: T) {
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    subscribe(cb: () => void) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(next: T) {
      value = next;
      for (const cb of listeners) cb();
    },
  };
}

function stream<T>() {
  const listeners = new Set<(v: T) => void>();
  return {
    on(cb: (v: T) => void) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    emit(v: T) {
      for (const cb of listeners) cb(v);
    },
    get size() {
      return listeners.size;
    },
  };
}

export function fakeHost() {
  const messages = stream<ChatMessage>();
  const events = stream<StreamEvent>();
  const deletions = stream<MessageDeletion>();
  const stats = store<readonly ViewerStats[]>([]);
  const sources = store<readonly SourceState[]>([]);
  const calls: unknown[][] = [];
  const record =
    (name: string) =>
    async (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  const host: WidgetHost = {
    onMessage: messages.on,
    onEvent: events.on,
    onDelete: deletions.on,
    stats,
    sources,
    actions: {
      sendMessage: record("sendMessage"),
      deleteMessage: record("deleteMessage"),
      timeout: record("timeout"),
      ban: record("ban"),
      updateStreamInfo: record("updateStreamInfo"),
      reconnect: record("reconnect"),
    },
  };
  return { host, messages, events, deletions, stats, sources, calls };
}
