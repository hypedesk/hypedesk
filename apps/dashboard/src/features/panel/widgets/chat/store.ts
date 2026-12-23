// SPDX-License-Identifier: AGPL-3.0-only
// Chat messages shared by every chat instance and the user card (#45). One store for the whole
// dashboard: several chat widgets feed it, and messages are deduplicated by id.
import {
  type ChatMessage,
  type Delivery,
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
const eventRow = (e: StreamEvent): ChatRow | undefined =>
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
  /** The message the moderation shortcuts act on (#68): clicked, or moved to with the arrows (issue 341). */
  selectedMessage: ChatRow | null;
  /** Counts the streamer's picks (not the updates from new messages), so the user card can come to the front on each (issue 352). */
  picks: number;
  /** Adds a row at the end; a replayed one (`d.replay`) where its time says. */
  add(m: ChatRow, d?: Delivery): void;
  remove(d: MessageDeletion): void;
  select(user: ChatUser | null): void;
  /** Selects a message and its author. */
  selectMessage(m: ChatRow): void;
  /** Selects a message only: the user card keeps its user (issue 341). */
  focusMessage(m: ChatRow): void;
  clear(): void;
}

// Ids currently in `messages`. Outside the state: it only answers "seen it?".
const ids = new Set<string>();

const deletes = (d: MessageDeletion) => (m: ChatRow) =>
  d.scope === "message"
    ? m.id === d.messageId
    : m.platform === d.platform && m.user.id === d.userId;

// TikTok signs picture URLs that expire within hours, so its newest URL wins. Elsewhere the first
// picture stays: a platform alternating URL forms would refetch it, and the card would flicker.
const picture = (old: string | undefined, next: ChatUser) =>
  (next.platform === "tiktok" || !old ? next.avatarUrl : undefined) || old;

export const useChatStore = create<ChatState>()((set) => ({
  messages: [],
  selectedUser: null,
  selectedMessage: null,
  picks: 0,
  add: (m, d) =>
    set((s) => {
      if (ids.has(m.id)) return s;
      ids.add(m.id);
      // The core replays every message and then the events, so an old redemption arrives after the
      // newest message (issue 517). Live rows keep their arrival order: the platforms' clocks differ.
      let at = s.messages.length;
      if (d?.replay) while (at > 0 && (s.messages[at - 1] as ChatRow).timestamp > m.timestamp) at--;
      const next = s.messages.toSpliced(at, 0, m);
      for (const old of next.splice(0, next.length - MAX_MESSAGES)) ids.delete(old.id);
      // The selected user follows their newest message: roles, badges, name (issue 271).
      const u = s.selectedUser;
      if (!u || u.platform !== m.platform || u.id !== m.user.id) return { messages: next };
      const user = { ...m.user, avatarUrl: picture(u.avatarUrl, m.user) };
      if (!user.avatarUrl) delete user.avatarUrl;
      const sm = s.selectedMessage;
      return {
        messages: next,
        selectedUser: user,
        // focusMessage can leave it on another user's message.
        selectedMessage:
          sm && sm.platform === m.platform && sm.user.id === m.user.id ? { ...sm, user } : sm,
      };
    }),
  remove: (d) =>
    set((s) => {
      const hit = deletes(d);
      if (!s.messages.some((m) => hit(m) && !m.deleted)) return s;
      return { messages: s.messages.map((m) => (hit(m) ? { ...m, deleted: true } : m)) };
    }),
  select: (selectedUser) =>
    set((s) => ({ selectedUser, selectedMessage: null, picks: s.picks + (selectedUser ? 1 : 0) })),
  selectMessage: (m) =>
    set((s) => ({ selectedUser: m.user, selectedMessage: m, picks: s.picks + 1 })),
  focusMessage: (selectedMessage) => set({ selectedMessage }),
  clear: () => {
    ids.clear();
    set({ messages: [], selectedUser: null, selectedMessage: null });
  },
}));

/** Feeds the store from the WidgetHost. Safe to call from several widgets at once. */
export function useChatFeed() {
  useChatMessages(useChatStore.getState().add);
  useMessageDeletions(useChatStore.getState().remove);
  useStreamEvents((e, d) => {
    const row = eventRow(e);
    if (row) useChatStore.getState().add(row, d);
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
