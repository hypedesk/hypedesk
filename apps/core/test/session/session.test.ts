// SPDX-License-Identifier: AGPL-3.0-only
import type {
  ChatMessage,
  MessageDeletion,
  StreamEvent,
  UnifiedUser,
  ViewerStats,
} from "@hypedesk/shared";
import { beforeEach, expect, test } from "vitest";
import type { Bus } from "../../src/bus/index.ts";
import { createSession, type Session } from "../../src/session/index.ts";

const HOUR = 3_600_000;

function fakeBus() {
  const subs = {
    message: new Set<(m: ChatMessage) => void>(),
    event: new Set<(e: StreamEvent) => void>(),
    stats: new Set<(s: ViewerStats) => void>(),
    del: new Set<(d: MessageDeletion, a: ChatMessage[]) => void>(),
  };
  const on =
    <T>(set: Set<T>) =>
    (cb: T) => {
      set.add(cb);
      return () => void set.delete(cb);
    };
  const bus: Pick<Bus, "onMessage" | "onEvent" | "onStats" | "onDelete"> = {
    onMessage: on(subs.message),
    onEvent: on(subs.event),
    onStats: on(subs.stats),
    onDelete: on(subs.del),
  };
  return { bus, subs };
}

const user: UnifiedUser = {
  platform: "twitch",
  id: "1",
  login: "user1",
  displayName: "User 1",
  badges: [],
  roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
};
const msg = (n: number, timestamp: number): ChatMessage => ({
  id: `twitch:m${n}`,
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  user,
  text: "hi",
  fragments: [],
  timestamp,
  raw: { secret: "payload" },
});
const ev = (n: number, timestamp: number): StreamEvent => ({
  id: `e${n}`,
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  type: "cheer",
  user,
  amount: 100,
  timestamp,
  raw: { secret: "payload" },
});

let now: number;
let fake: ReturnType<typeof fakeBus>;
let session: Session;
const emit = <A extends unknown[]>(set: Set<(...a: A) => void>, ...a: A) => {
  for (const cb of set) cb(...a);
};

beforeEach(() => {
  now = 10 * HOUR;
  fake = fakeBus();
  session = createSession(fake.bus, { now: () => now, maxMessages: 2, maxEvents: 2 });
});

test("keeps stats, messages and events without raw, in that order", () => {
  emit(fake.subs.message, msg(1, now));
  emit(fake.subs.event, ev(1, now));
  emit(fake.subs.stats, { platform: "twitch", viewers: 3, updatedAt: now });
  const frames = session.frames();
  expect(frames.map((f) => f.type)).toEqual(["stats", "message", "event"]);
  expect(JSON.stringify(frames)).not.toContain("payload");
});

test("bounds messages and events by count", () => {
  for (const n of [1, 2, 3]) {
    emit(fake.subs.message, msg(n, now));
    emit(fake.subs.event, ev(n, now));
  }
  const ids = session.frames().map((f) => (f.data as { id: string }).id);
  expect(ids).toEqual(["twitch:m2", "twitch:m3", "e2", "e3"]);
});

test("applies deletions to kept messages", () => {
  emit(fake.subs.message, msg(1, now));
  emit(fake.subs.message, msg(2, now));
  const deletion: MessageDeletion = {
    scope: "message",
    messageId: "twitch:m1",
    platform: "twitch",
    sourceId: "twitch:streamerbot",
    timestamp: now,
  };
  emit(fake.subs.del, deletion, [{ ...msg(1, now), deleted: true }]);
  const [first, second] = session.frames().map((f) => f.data as ChatMessage);
  expect(first).toMatchObject({ id: "twitch:m1", deleted: true });
  expect(first?.raw).toBeUndefined();
  expect(second?.deleted).toBeUndefined();
});

test("drops items older than the time window", () => {
  emit(fake.subs.event, ev(1, now));
  now += 13 * HOUR;
  emit(fake.subs.event, ev(2, now - HOUR));
  expect(session.frames().map((f) => (f.data as StreamEvent).id)).toEqual(["e2"]);
});

test("session start is the earliest startedAt, or the core start when earlier", () => {
  // Core started at 10 h; the stream at 9 h: an event from 8 h is before the session.
  emit(fake.subs.stats, { platform: "twitch", viewers: 1, updatedAt: now, startedAt: 9 * HOUR });
  emit(fake.subs.event, ev(1, 8 * HOUR));
  emit(fake.subs.event, ev(2, 9 * HOUR));
  expect(session.frames().filter((f) => f.type === "event")).toHaveLength(1);
  // A later startedAt (e.g. a stream restart) never moves the start forward.
  emit(fake.subs.stats, { platform: "twitch", viewers: 1, updatedAt: now, startedAt: 11 * HOUR });
  emit(fake.subs.event, ev(3, 9.5 * HOUR));
  expect(session.frames().filter((f) => f.type === "event")).toHaveLength(2);
});

test("close stops recording", () => {
  session.close();
  emit(fake.subs.message, msg(1, now));
  expect(session.frames()).toEqual([]);
});
