// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, expect, test } from "vitest";
import {
  MAX_MESSAGES,
  selectRecentMessages,
  selectSelectedUser,
  useChatStore,
} from "../../../src/widgets/chat/store.ts";
import { message } from "./messages.ts";

const state = () => useChatStore.getState();

beforeEach(() => state().clear());

test("adds messages in order and ignores a message it already has", () => {
  state().add(message(1));
  state().add(message(2));
  state().add(message(1));
  expect(state().messages.map((m) => m.id)).toEqual(["twitch:m1", "twitch:m2"]);
});

test("marks one message deleted, or every message of a user on that platform", () => {
  state().add(message(1));
  state().add(message(8)); // same user as 1 (u1)
  state().add(message(2));
  state().add(message(15, { platform: "kick", id: "kick:m15" })); // u1, other platform
  state().remove({
    scope: "message",
    messageId: "twitch:m2",
    platform: "twitch",
    sourceId: "twitch:streamerbot",
    timestamp: 0,
  });
  expect(state().messages.map((m) => !!m.deleted)).toEqual([false, false, true, false]);
  state().remove({
    scope: "user",
    userId: "u1",
    platform: "twitch",
    sourceId: "twitch:streamerbot",
    timestamp: 0,
  });
  expect(state().messages.map((m) => !!m.deleted)).toEqual([true, true, true, false]);
});

test("keeps only the newest MAX_MESSAGES, and a trimmed id can come back", () => {
  for (let n = 0; n < MAX_MESSAGES + 5; n++) state().add(message(n));
  expect(state().messages).toHaveLength(MAX_MESSAGES);
  expect(state().messages[0]?.id).toBe("twitch:m5");
  state().add(message(0));
  expect(state().messages.at(-1)?.id).toBe("twitch:m0");
});

test("selectors for the user card: recent messages of a user, newest first, and the selection", () => {
  for (let n = 0; n < 30; n++) state().add(message(n));
  const user = { platform: "twitch" as const, id: "u3" };
  expect(selectRecentMessages(user, 2)(state()).map((m) => m.id)).toEqual([
    "twitch:m24",
    "twitch:m17",
  ]);
  expect(selectSelectedUser(state())).toBeNull();
  const picked = message(3).user;
  state().select(picked);
  expect(selectSelectedUser(state())).toBe(picked);
});

test("10,000 messages from a busy chat are all ingested", () => {
  for (let n = 0; n < 10_000; n++) state().add(message(n));
  expect(state().messages).toHaveLength(10_000);
});

test("refreshes the selected user's picture from a newer message (expired TikTok URLs)", () => {
  const pic = (avatarUrl: string, n: number) => {
    const m = message(n);
    return { ...m, user: { ...m.user, avatarUrl } };
  };
  state().add(pic("https://cdn.example/old.jpg", 1));
  state().select(state().messages[0]?.user ?? null);
  state().add(pic("https://cdn.example/new.jpg", 8)); // same user (u1)
  expect(selectSelectedUser(state())?.avatarUrl).toBe("https://cdn.example/new.jpg");
  state().add(pic("https://cdn.example/other.jpg", 2)); // another user
  expect(selectSelectedUser(state())?.avatarUrl).toBe("https://cdn.example/new.jpg");
});
