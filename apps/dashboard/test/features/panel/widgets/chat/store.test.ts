// SPDX-License-Identifier: AGPL-3.0-only
import { beforeEach, expect, test } from "vitest";
import {
  MAX_MESSAGES,
  selectRecentMessages,
  selectSelectedUser,
  useChatStore,
} from "../../../../../src/features/panel/widgets/chat/store.ts";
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

test("a replayed row goes where its time says; live ones always at the end (#517)", () => {
  const at = (n: number) => message(n);
  const replay = { replay: true };
  for (const n of [1, 3, 5]) state().add(at(n), replay);
  // The core replays the events after the messages, whatever their time.
  state().add(at(2), replay);
  state().add(at(0), replay);
  state().add(at(6), replay);
  // Live, but from a source whose clock runs behind.
  state().add(at(4));
  expect(state().messages.map((m) => m.text)).toEqual(
    [0, 1, 2, 3, 5, 6, 4].map((n) => `hello ${n}`),
  );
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

const by = (n: number, user: object, platform: "twitch" | "tiktok" = "twitch") => {
  const m = message(n, { platform, id: `${platform}:m${n}` });
  return { ...m, user: { ...m.user, platform, ...user } };
};

test("the selected user and message take the newest user object of the same user", () => {
  state().add(by(1, { displayName: "Old" }));
  state().selectMessage(state().messages[0] as never);
  const mod = { broadcaster: false, mod: true, vip: false, subscriber: false };
  state().add(by(8, { displayName: "New", roles: mod, color: "#123456" })); // same user (u1)
  expect(selectSelectedUser(state())).toMatchObject({ displayName: "New", roles: mod });
  expect(state().selectedMessage?.user).toMatchObject({ displayName: "New", roles: mod });
  expect(state().selectedMessage?.id).toBe("twitch:m1");
  state().add(by(2, { displayName: "Other" })); // another user
  expect(selectSelectedUser(state())?.displayName).toBe("New");
});

test("focusMessage moves the moderation target without opening the card (issue 341)", () => {
  state().add(by(1, { displayName: "One" }));
  state().add(by(2, { displayName: "Two" }));
  state().selectMessage(state().messages[0] as never);
  state().focusMessage(state().messages[1] as never);
  expect(state().selectedMessage?.id).toBe("twitch:m2");
  expect(selectSelectedUser(state())?.displayName).toBe("One");
  // A new message by the card's user leaves another user's selected message alone.
  state().add(by(8, { displayName: "One again" }));
  expect(state().selectedMessage?.user.displayName).toBe("Two");
});

test("refreshes TikTok pictures (signed URLs expire), keeps others and never drops one", () => {
  state().add(by(1, { avatarUrl: "https://tt/old" }, "tiktok"));
  state().select(state().messages[0]?.user ?? null);
  state().add(by(8, { avatarUrl: "https://tt/new" }, "tiktok"));
  expect(selectSelectedUser(state())?.avatarUrl).toBe("https://tt/new");
  state().add(by(15, { avatarUrl: "" }, "tiktok"));
  state().add(by(22, {}, "tiktok"));
  expect(selectSelectedUser(state())?.avatarUrl).toBe("https://tt/new");

  state().add(by(29, { avatarUrl: "https://tw/a" }));
  state().select(state().messages.at(-1)?.user ?? null);
  state().add(by(36, { avatarUrl: "https://tw/a?size=2" })); // same picture, other URL form
  expect(selectSelectedUser(state())?.avatarUrl).toBe("https://tw/a");
});
