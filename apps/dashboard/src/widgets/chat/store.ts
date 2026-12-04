// SPDX-License-Identifier: AGPL-3.0-only
// Chat messages shared by every chat instance and the user card (#45). One store for the whole
// dashboard: several chat widgets feed it, and messages are deduplicated by id.
import {
  type ChatMessage,
  type MessageDeletion,
  type Platform,
  useChatMessages,
  useMessageDeletions,
} from "@hypedesk/widget-sdk";
import { create } from "zustand";

export type ChatUser = ChatMessage["user"];

/** Newest messages kept, across platforms. */
export const MAX_MESSAGES = 10_000;

export interface ChatState {
  messages: readonly ChatMessage[];
  /** The user whose name was clicked last, for the user card. */
  selectedUser: ChatUser | null;
  add(m: ChatMessage): void;
  remove(d: MessageDeletion): void;
  select(user: ChatUser | null): void;
  clear(): void;
}

// Ids currently in `messages`. Outside the state: it only answers "seen it?".
const ids = new Set<string>();

const deletes = (d: MessageDeletion) => (m: ChatMessage) =>
  d.scope === "message"
    ? m.id === d.messageId
    : m.platform === d.platform && m.user.id === d.userId;

export const useChatStore = create<ChatState>()((set) => ({
  messages: [],
  selectedUser: null,
  add: (m) =>
    set((s) => {
      if (ids.has(m.id)) return s;
      ids.add(m.id);
      const next = [...s.messages, m];
      for (const old of next.splice(0, next.length - MAX_MESSAGES)) ids.delete(old.id);
      return { messages: next };
    }),
  remove: (d) =>
    set((s) => {
      const hit = deletes(d);
      if (!s.messages.some((m) => hit(m) && !m.deleted)) return s;
      return { messages: s.messages.map((m) => (hit(m) ? { ...m, deleted: true } : m)) };
    }),
  select: (selectedUser) => set({ selectedUser }),
  clear: () => {
    ids.clear();
    set({ messages: [], selectedUser: null });
  },
}));

/** Feeds the store from the WidgetHost. Safe to call from several widgets at once. */
export function useChatFeed() {
  useChatMessages(useChatStore.getState().add);
  useMessageDeletions(useChatStore.getState().remove);
}

export const selectMessages = (s: ChatState) => s.messages;
export const selectSelectedUser = (s: ChatState) => s.selectedUser;

/**
 * A user's latest messages, newest first. Returns a new array: in React wrap it with `useShallow`,
 * e.g. `useChatStore(useShallow(selectRecentMessages(user, 20)))`.
 */
export const selectRecentMessages =
  (user: { platform: Platform; id: string }, limit = 50) =>
  (s: ChatState): ChatMessage[] => {
    const out: ChatMessage[] = [];
    for (let i = s.messages.length - 1; i >= 0 && out.length < limit; i--) {
      const m = s.messages[i] as ChatMessage;
      if (m.platform === user.platform && m.user.id === user.id) out.push(m);
    }
    return out;
  };
