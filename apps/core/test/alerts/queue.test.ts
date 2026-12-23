// SPDX-License-Identifier: AGPL-3.0-only
import type { DataSource, StreamEvent } from "@hypedesk/shared";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createAlertQueue, DEFAULT_ALERT_CONFIG } from "../../src/alerts/index.ts";
import { createBus } from "../../src/bus/index.ts";

const user = (id: string, platform: StreamEvent["platform"] = "twitch") => ({
  platform,
  id,
  login: id,
  displayName: id,
  badges: [],
  roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
});
let n = 0;
const ev = (e: Partial<StreamEvent> & Pick<StreamEvent, "type">): StreamEvent => {
  const platform = e.platform ?? "twitch";
  return {
    id: `e${++n}`,
    platform,
    sourceId: `${platform}:streamerbot`,
    user: user(`u${n}`, platform),
    timestamp: Date.now(),
    ...e,
  };
};

const fakeBus = () => {
  let emit: (e: StreamEvent) => void = () => {};
  return {
    onEvent: (cb: (e: StreamEvent) => void) => {
      emit = cb;
      return () => {};
    },
    emit: (e: StreamEvent) => emit(e),
  };
};

const setup = (config = {}) => {
  const bus = fakeBus();
  const onChange = vi.fn();
  const q = createAlertQueue(bus, { config: { ...DEFAULT_ALERT_CONFIG, ...config }, onChange });
  const now = () => q.state().current?.alert.event.type;
  const ids = () => q.state().queue.map((a) => a.event.id);
  return { bus, q, onChange, now, ids };
};

beforeEach(() => {
  vi.useFakeTimers();
  n = 0;
});
afterEach(() => vi.useRealTimers());

test("plays alerts one at a time in arrival order, each for the configured duration", () => {
  const { bus, q, ids } = setup({ durationMs: 5000 });
  bus.emit(ev({ type: "follow" }));
  bus.emit(ev({ type: "cheer", amount: 100 }));
  bus.emit(ev({ type: "raid", amount: 5 }));
  expect(q.state().current?.alert.event.id).toBe("e1");
  expect(q.state().current?.endsAt).toBe(Date.now() + 5000);
  expect(ids()).toEqual(["e2", "e3"]);
  vi.advanceTimersByTime(5000);
  expect(q.state().current?.alert.event.id).toBe("e2");
  vi.advanceTimersByTime(10_000);
  expect(q.state().current).toBeUndefined();
  expect(q.state().history.map((a) => a.event.id)).toEqual(["e3", "e2", "e1"]);
});

test("pause lets the alert on screen finish and holds the rest until resume", () => {
  const { bus, q, now } = setup({ durationMs: 1000 });
  bus.emit(ev({ type: "follow" }));
  bus.emit(ev({ type: "cheer", amount: 1 }));
  q.pause();
  expect(q.state().paused).toBe(true);
  expect(now()).toBe("follow");
  vi.advanceTimersByTime(5000);
  expect(now()).toBeUndefined();
  expect(q.state().queue).toHaveLength(1);
  q.resume();
  expect(now()).toBe("cheer");
});

test("skip ends the current alert and starts the next; clear empties the queue", () => {
  const { bus, q, ids } = setup();
  for (let i = 0; i < 4; i++) bus.emit(ev({ type: "follow" }));
  q.skip();
  expect(q.state().current?.alert.event.id).toBe("e2");
  expect(q.state().history.map((a) => a.event.id)).toEqual(["e1"]);
  q.clear();
  expect(ids()).toEqual([]);
  expect(q.state().current?.alert.event.id).toBe("e2");
});

test("replay queues a past alert next, and every play bumps `play`", () => {
  const { bus, q, ids } = setup({ durationMs: 1000 });
  bus.emit(ev({ type: "follow" }));
  const first = q.state().current;
  vi.advanceTimersByTime(1000);
  bus.emit(ev({ type: "cheer", amount: 1 }));
  bus.emit(ev({ type: "raid", amount: 1 }));
  const past = q.state().history[0];
  expect(q.replay(past?.id ?? "")).toBe(true);
  expect(ids()).toEqual(["e1", "e3"]);
  expect(q.state().queue[0]?.replay).toBe(true);
  vi.advanceTimersByTime(1000);
  const again = q.state().current;
  expect(again?.alert.event.id).toBe("e1");
  expect(again?.play).toBeGreaterThan(first?.play ?? Infinity);
  // A replay does not enter the history twice.
  vi.advanceTimersByTime(1000);
  expect(q.state().history.map((a) => a.event.id)).toEqual(["e2", "e1"]);
  expect(q.replay("nope")).toBe(false);
});

test("alert types are configured per platform", () => {
  const { bus, q } = setup({
    types: { ...DEFAULT_ALERT_CONFIG.types, twitch: ["cheer"], tiktok: ["follow"] },
  });
  bus.emit(ev({ type: "follow", platform: "twitch" }));
  bus.emit(ev({ type: "follow", platform: "tiktok" }));
  bus.emit(ev({ type: "share", platform: "tiktok" }));
  bus.emit(ev({ type: "cheer", platform: "twitch", amount: 1 }));
  expect(q.state().current?.alert.event.platform).toBe("tiktok");
  expect(q.state().queue.map((a) => `${a.event.platform}:${a.event.type}`)).toEqual([
    "twitch:cheer",
  ]);
});

test("TikTok gifts below the diamond threshold are skipped", () => {
  const { bus, q } = setup({ minDiamonds: 10 });
  bus.emit(ev({ type: "tiktokGift", platform: "tiktok", amount: 1, giftName: "Rose" }));
  bus.emit(ev({ type: "tiktokGift", platform: "tiktok", amount: 10, giftName: "Doughnut" }));
  expect(q.state().current?.alert.event.giftName).toBe("Doughnut");
  expect(q.state().queue).toHaveLength(0);
});

test("likes alert only on milestones of the session total, never per like event", () => {
  const { bus, q } = setup({ likeMilestone: 1000, durationMs: 1000 });
  const like = (amount: number) => bus.emit(ev({ type: "like", platform: "tiktok", amount }));
  like(400);
  like(500);
  expect(q.state().current).toBeUndefined();
  like(200); // 1,100
  expect(q.state().current?.alert.event).toMatchObject({ type: "like", amount: 1000 });
  like(2500); // 3,600: crosses 2,000 and 3,000 at once → one alert
  vi.advanceTimersByTime(1000);
  expect(q.state().current?.alert.event.amount).toBe(3000);
  expect(q.state().queue).toHaveLength(0);
});

test("likes never alert when the milestone is 0 or `like` is off for the platform", () => {
  const off = setup({ likeMilestone: 0 });
  off.bus.emit(ev({ type: "like", platform: "tiktok", amount: 5000 }));
  expect(off.q.state().current).toBeUndefined();
  const notTyped = setup({ types: { ...DEFAULT_ALERT_CONFIG.types, tiktok: ["follow"] } });
  notTyped.bus.emit(ev({ type: "like", platform: "tiktok", amount: 5000 }));
  expect(notTyped.q.state().current).toBeUndefined();
});

test("a gift bomb from one user within the merge window becomes one alert", () => {
  const { bus, q } = setup({ mergeMs: 3000 });
  const gifter = user("gifter");
  for (let i = 0; i < 20; i++) {
    bus.emit(ev({ type: "giftSub", user: gifter, recipient: user(`r${i}`), amount: 1 }));
    vi.advanceTimersByTime(100);
  }
  // Waits for the window to close before playing.
  expect(q.state().current).toBeUndefined();
  expect(q.state().queue).toHaveLength(1);
  vi.advanceTimersByTime(3000);
  const played = q.state().current?.alert.event;
  expect(played?.amount).toBe(20);
  expect(played?.recipient).toBeUndefined();
  expect(q.state().queue).toHaveLength(0);
});

test("gift subs from different users or outside the window stay separate", () => {
  const { bus, q } = setup({ mergeMs: 1000 });
  bus.emit(ev({ type: "giftSub", user: user("a"), amount: 5 }));
  bus.emit(ev({ type: "giftSub", user: user("b"), amount: 1 }));
  vi.advanceTimersByTime(1500);
  bus.emit(ev({ type: "giftSub", user: user("a"), amount: 1 }));
  expect(q.state().current?.alert.event.amount).toBe(5);
  expect(q.state().queue.map((a) => a.event.user?.id)).toEqual(["b", "a"]);
});

test("an event id seen twice alerts once", () => {
  const { bus, q } = setup();
  const e = ev({ type: "follow" });
  bus.emit(e);
  bus.emit({ ...e });
  expect(q.state().queue).toHaveLength(0);
  expect(q.state().current?.alert.event.id).toBe(e.id);
});

test("an event the bus deduplicates (same event via two sources) never alerts twice", () => {
  const bus = createBus();
  const q = createAlertQueue(bus, { config: DEFAULT_ALERT_CONFIG });
  const source = (id: string) => {
    let emit: (e: StreamEvent) => void = () => {};
    const s = {
      id,
      platform: "twitch",
      onMessage: () => () => {},
      onEvent: (cb: (e: StreamEvent) => void) => {
        emit = cb;
        return () => {};
      },
      onStats: () => () => {},
    } as unknown as DataSource;
    bus.addSource(s);
    return (e: StreamEvent) => emit(e);
  };
  const a = source("twitch:a");
  const b = source("twitch:b");
  const e = ev({ type: "cheer", amount: 100 });
  a(e);
  b({ ...e, id: "other-synthetic-id" });
  expect(q.state().current?.alert.event.id).toBe(e.id);
  expect(q.state().queue).toHaveLength(0);
});

test("raw payloads stay out of alerts; changes are reported", () => {
  const { bus, q, onChange } = setup();
  bus.emit({ ...ev({ type: "follow" }), raw: { secret: 1 } });
  expect(q.state().current?.alert.event).not.toHaveProperty("raw");
  expect(onChange).toHaveBeenCalled();
});

test("a new config applies to the next events", () => {
  const { bus, q } = setup();
  q.setConfig({ ...DEFAULT_ALERT_CONFIG, types: { ...DEFAULT_ALERT_CONFIG.types, twitch: [] } });
  bus.emit(ev({ type: "follow" }));
  expect(q.state().current).toBeUndefined();
  expect(q.config().types.twitch).toEqual([]);
});

test("a test alert plays next, and stays out of the history (#281)", () => {
  const { bus, q, ids } = setup({ durationMs: 5000 });
  bus.emit(ev({ type: "follow" }));
  bus.emit(ev({ type: "raid", amount: 3 }));
  q.test(ev({ type: "cheer", amount: 100 }));
  expect(ids()).toEqual(["e3", "e2"]);
  expect(q.state().queue[0]).toMatchObject({ test: true });
  expect(q.state().queue[0]).not.toHaveProperty("canvas");
  vi.advanceTimersByTime(5000);
  expect(q.state().current?.alert.event.id).toBe("e3");
  vi.advanceTimersByTime(5000);
  expect(q.state().history.map((a) => a.event.id)).toEqual(["e1"]);
});

test("`duration` sets the time on screen per alert, else the configured one (#281)", () => {
  const bus = fakeBus();
  const q = createAlertQueue(bus, {
    config: { ...DEFAULT_ALERT_CONFIG, durationMs: 5000 },
    duration: (a) => (a.event.type === "raid" ? 9000 : undefined),
  });
  bus.emit(ev({ type: "raid", amount: 3 }));
  expect(q.state().current?.endsAt).toBe(Date.now() + 9000);
  vi.advanceTimersByTime(9000);
  bus.emit(ev({ type: "follow" }));
  expect(q.state().current?.endsAt).toBe(Date.now() + 5000);
});

test("release ends the current alert only when its play matches (#308 widget hold)", () => {
  const { bus, q, now } = setup();
  bus.emit(ev({ type: "follow" }));
  bus.emit(ev({ type: "raid" }));
  const play = q.state().current?.play ?? 0;
  expect(q.release(play + 1)).toBe(false);
  expect(now()).toBe("follow");
  expect(q.release(play)).toBe(true);
  expect(now()).toBe("raid");
  expect(q.state().history.map((a) => a.event.type)).toEqual(["follow"]);
  expect(q.release(play)).toBe(false);
});

test("a lone gift sub sends its state when the merge window closes (#513)", () => {
  const { bus, q, onChange } = setup({ mergeMs: 3000, durationMs: 1000 });
  bus.emit(ev({ type: "giftSub", user: user("a"), amount: 1 }));
  expect(q.state().current).toBeUndefined();
  onChange.mockClear();
  vi.advanceTimersByTime(3000);
  expect(onChange.mock.lastCall?.[0].current?.alert.event.type).toBe("giftSub");
});

test("an alert ended by its timer sends the state, and the next one starts in it (#513)", () => {
  const { bus, onChange } = setup({ durationMs: 1000 });
  bus.emit(ev({ type: "follow" }));
  bus.emit(ev({ type: "cheer", amount: 1 }));
  onChange.mockClear();
  vi.advanceTimersByTime(1000);
  expect(onChange.mock.lastCall?.[0].current?.alert.event.type).toBe("cheer");
  vi.advanceTimersByTime(1000);
  expect(onChange.mock.lastCall?.[0].current).toBeUndefined();
});

test("the seen set is capped, so an old id can alert again (#513)", () => {
  const { bus, q } = setup({ durationMs: 1 });
  const first = ev({ type: "follow" });
  bus.emit(first);
  for (let i = 0; i < 5000; i++) {
    bus.emit(ev({ type: "follow", id: `x${i}` }));
    vi.advanceTimersByTime(1);
  }
  vi.advanceTimersByTime(10);
  bus.emit(first);
  expect(q.state().current?.alert.event.id).toBe(first.id);
});
