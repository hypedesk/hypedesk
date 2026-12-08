// SPDX-License-Identifier: AGPL-3.0-only
// Chat messages shared by every chat instance and the user card (#45). One store for the whole
// dashboard: several chat widgets feed it, and messages are deduplicated by id.
import {
  type ChatMessage,
  type MessageDeletion,
  type Platform,
  type StreamEvent,
  useChatMessages,
  useMessageDeletions,
  useStreamEvents,
} from "@hypedesk/widget-sdk";
import { create } from "zustand";

export type ChatUser = ChatMessage["user"];
/** A chat row: a message, or an event that carries one (`event` set, issue 216). */
export type ChatRow = ChatMessage & { event?: StreamEvent };

// Events whose message the viewer wrote for the streamer to read: they also show in chat (issue 216).
const CHAT_EVENTS = new Set<StreamEvent["type"]>(["redemption", "sub", "resub"]);

/** The chat row for an event that carries a message, or undefined when it doesn't belong in chat. */
export const eventRow = (e: StreamEvent): ChatRow | undefined =>
  CHAT_EVENTS.has(e.type) && e.user && e.message?.trim()
    ? {
        id: e.id,
        platform: e.platform,
        sourceId: e.sourceId,
        user: e.user,
        text: e.message,
        fragments: [],
        timestamp: e.timestamp,
        event: e,
      }
    : undefined;

/** Newest messages kept, across platforms. */
export const MAX_MESSAGES = 10_000;

export interface ChatState {
  messages: readonly ChatRow[];
  /** The user whose name was clicked last, for the user card. */
  selectedUser: ChatUser | null;
  /** The message whose author was clicked last, for the moderation shortcuts (#68). */
  selectedMessage: ChatRow | null;
  add(m: ChatRow): void;
  remove(d: MessageDeletion): void;
  select(user: ChatUser | null): void;
  /** Selects a message and its author. */
  selectMessage(m: ChatRow): void;
  clear(): void;
}

// Ids currently in `messages`. Outside the state: it only answers "seen it?".
const ids = new Set<string>();

const deletes = (d: MessageDeletion) => (m: ChatRow) =>
  d.scope === "message"
    ? m.id === d.messageId
    : m.platform === d.platform && m.user.id === d.userId;

export const useChatStore = create<ChatState>()((set) => ({
  messages: [],
  selectedUser: null,
  selectedMessage: null,
  add: (m) =>
    set((s) => {
      if (ids.has(m.id)) return s;
      ids.add(m.id);
      const next = [...s.messages, m];
      for (const old of next.splice(0, next.length - MAX_MESSAGES)) ids.delete(old.id);
      // TikTok picture URLs expire within hours: the selected user takes the newest one (issue 271).
      const u = s.selectedUser;
      const pic = m.user.avatarUrl;
      if (u && pic && pic !== u.avatarUrl && u.platform === m.platform && u.id === m.user.id)
        return { messages: next, selectedUser: { ...u, avatarUrl: pic } };
      return { messages: next };
    }),
  remove: (d) =>
    set((s) => {
      const hit = deletes(d);
      if (!s.messages.some((m) => hit(m) && !m.deleted)) return s;
      return { messages: s.messages.map((m) => (hit(m) ? { ...m, deleted: true } : m)) };
    }),
  select: (selectedUser) => set({ selectedUser, selectedMessage: null }),
  selectMessage: (m) => set({ selectedUser: m.user, selectedMessage: m }),
  clear: () => {
    ids.clear();
    set({ messages: [], selectedUser: null, selectedMessage: null });
  },
}));

/** Feeds the store from the WidgetHost. Safe to call from several widgets at once. */
export function useChatFeed() {
  useChatMessages(useChatStore.getState().add);
  useMessageDeletions(useChatStore.getState().remove);
  useStreamEvents((e) => {
    const row = eventRow(e);
    if (row) useChatStore.getState().add(row);
  });
}

export const selectMessages = (s: ChatState) => s.messages;
export const selectSelectedUser = (s: ChatState) => s.selectedUser;

/**
 * A user's latest messages, newest first. Returns a new array: in React wrap it with `useShallow`,
 * e.g. `useChatStore(useShallow(selectRecentMessages(user, 20)))`.
 */
export const selectRecentMessages =
  (user: { platform: Platform; id: string }, limit = 50) =>
  (s: ChatState): ChatRow[] => {
    const out: ChatRow[] = [];
    for (let i = s.messages.length - 1; i >= 0 && out.length < limit; i--) {
      const m = s.messages[i] as ChatRow;
      if (m.platform === user.platform && m.user.id === user.id) out.push(m);
    }
    return out;
  };
