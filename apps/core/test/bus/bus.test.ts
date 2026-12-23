// SPDX-License-Identifier: AGPL-3.0-only
import type {
  Capabilities,
  ChatMessage,
  DataSource,
  MessageDeletion,
  Platform,
  StreamEvent,
  StreamInfoUpdate,
  UnifiedUser,
  ViewerStats,
} from "@hypedesk/shared";
import { beforeEach, describe, expect, test } from "vitest";
import { type Bus, createBus } from "../../src/bus/index.ts";

const caps: Capabilities = {
  readChat: true,
  readEvents: true,
  viewerCount: true,
  sendMessage: true,
  replyMessage: false,
  deleteMessage: false,
  timeout: false,
  ban: false,
  updateStreamInfo: false,
  polls: false,
};

/** In-memory source: tests push payloads through `emit`. */
function fakeSource(platform: Platform, kind: DataSource["kind"]) {
  type Cb<T> = (x: T) => void;
  const subs = {
    message: new Set<Cb<ChatMessage>>(),
    event: new Set<Cb<StreamEvent>>(),
    stats: new Set<Cb<ViewerStats>>(),
    del: new Set<Cb<MessageDeletion>>(),
    info: new Set<Cb<StreamInfoUpdate>>(),
  };
  const on =
    <T>(set: Set<Cb<T>>) =>
    (cb: Cb<T>) => {
      set.add(cb);
      return () => {
        set.delete(cb);
      };
    };
  const source: DataSource = {
    id: `${platform}:${kind}`,
    platform,
    kind,
    capabilities: caps,
    connect: async () => {},
    disconnect: async () => {},
    onStatus: () => () => {},
    onMessage: on(subs.message),
    onEvent: on(subs.event),
    onStats: on(subs.stats),
    onDelete: on(subs.del),
    onStreamInfo: on(subs.info),
  };
  return {
    source,
    subs,
    message: (m: ChatMessage) => {
      for (const cb of subs.message) cb(m);
    },
    event: (e: StreamEvent) => {
      for (const cb of subs.event) cb(e);
    },
    stats: (s: ViewerStats) => {
      for (const cb of subs.stats) cb(s);
    },
    del: (d: MessageDeletion) => {
      for (const cb of subs.del) cb(d);
    },
    info: (i: StreamInfoUpdate) => {
      for (const cb of subs.info) cb(i);
    },
  };
}

const user = (platform: Platform, id: string): UnifiedUser => ({
  platform,
  id,
  login: `user${id}`,
  displayName: `User ${id}`,
  badges: [],
  roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
});

const msg = (sourceId: string, nativeId: string, userId = "1"): ChatMessage => {
  const platform = sourceId.split(":")[0] as Platform;
  return {
    id: `${platform}:${nativeId}`,
    platform,
    sourceId,
    user: user(platform, userId),
    text: "hi",
    fragments: [{ type: "text", text: "hi" }],
    timestamp: 0,
  };
};

const ev = (sourceId: string, id: string, over: Partial<StreamEvent> = {}): StreamEvent => {
  const platform = sourceId.split(":")[0] as Platform;
  return {
    id,
    platform,
    sourceId,
    type: "follow",
    user: user(platform, "1"),
    timestamp: 0,
    ...over,
  };
};

let now = 0;
let bus: Bus;
let got: {
  messages: ChatMessage[];
  events: StreamEvent[];
  stats: ViewerStats[];
  deletions: [MessageDeletion, ChatMessage[]][];
};

beforeEach(() => {
  now = 1_000_000;
  bus = createBus({ now: () => now, windowMs: 10_000, historySize: 3 });
  got = { messages: [], events: [], stats: [], deletions: [] };
  bus.onMessage((m) => got.messages.push(m));
  bus.onEvent((e) => got.events.push(e));
  bus.onStats((s) => got.stats.push(s));
  bus.onDelete((d, affected) => got.deletions.push([d, affected]));
});

describe("routing", () => {
  test("forwards messages, events and stats from every source", () => {
    const kick = fakeSource("kick", "streamerbot");
    const tiktok = fakeSource("tiktok", "tikfinity");
    bus.addSource(kick.source);
    bus.addSource(tiktok.source);
    kick.message(msg("kick:streamerbot", "a"));
    tiktok.event(ev("tiktok:tikfinity", "g1", { type: "tiktokGift" }));
    kick.stats({ platform: "kick", viewers: 5, updatedAt: 0 });
    expect(got.messages.map((m) => m.id)).toEqual(["kick:a"]);
    expect(got.events.map((e) => e.id)).toEqual(["g1"]);
    expect(got.stats).toEqual([{ platform: "kick", viewers: 5, updatedAt: 0 }]);
  });

  test("removing a source unsubscribes it", () => {
    const kick = fakeSource("kick", "streamerbot");
    const remove = bus.addSource(kick.source);
    remove();
    expect(
      kick.subs.message.size + kick.subs.event.size + kick.subs.stats.size + kick.subs.del.size,
    ).toBe(0);
  });

  test("bus unsubscribe stops delivery", () => {
    const kick = fakeSource("kick", "streamerbot");
    bus.addSource(kick.source);
    const seen: string[] = [];
    const off = bus.onMessage((m) => seen.push(m.id));
    off();
    kick.message(msg("kick:streamerbot", "a"));
    expect(seen).toEqual([]);
  });
});

describe("dedupe by native id + window", () => {
  test("same message id from two sources is emitted once", () => {
    const sb = fakeSource("kick", "streamerbot");
    const direct = fakeSource("kick", "direct");
    bus.addSource(sb.source);
    bus.addSource(direct.source);
    sb.message(msg("kick:streamerbot", "a"));
    now += 50;
    direct.message(msg("kick:direct", "a"));
    expect(got.messages).toHaveLength(1);
    expect(got.messages[0]?.sourceId).toBe("kick:streamerbot");
  });

  test("replay of a seen id from the same source (reconnect) is dropped", () => {
    const tt = fakeSource("tiktok", "tikfinity");
    bus.addSource(tt.source);
    tt.message(msg("tiktok:tikfinity", "m1"));
    tt.event(ev("tiktok:tikfinity", "tiktok:g1", { type: "tiktokGift", amount: 5 }));
    now += 3_000;
    tt.message(msg("tiktok:tikfinity", "m1"));
    tt.event(ev("tiktok:tikfinity", "tiktok:g1", { type: "tiktokGift", amount: 5 }));
    expect(got.messages).toHaveLength(1);
    expect(got.events).toHaveLength(1);
  });

  test("same id after the window passes again", () => {
    const sb = fakeSource("kick", "streamerbot");
    bus.addSource(sb.source);
    sb.message(msg("kick:streamerbot", "a"));
    now += 10_001;
    sb.message(msg("kick:streamerbot", "a"));
    expect(got.messages).toHaveLength(2);
  });

  test("same native id on different platforms is not a duplicate", () => {
    const kick = fakeSource("kick", "streamerbot");
    const twitch = fakeSource("twitch", "streamerbot");
    bus.addSource(kick.source);
    bus.addSource(twitch.source);
    kick.message(msg("kick:streamerbot", "x"));
    twitch.message(msg("twitch:streamerbot", "x"));
    expect(got.messages).toHaveLength(2);
  });
});

describe("near-duplicates", () => {
  test("same event with different synthetic ids from two sources is emitted once", () => {
    const sb = fakeSource("kick", "streamerbot");
    const direct = fakeSource("kick", "direct");
    bus.addSource(sb.source);
    bus.addSource(direct.source);
    // Time-bucket boundary: each source bucketed into a different synthetic id.
    sb.event(ev("kick:streamerbot", "kick:follow:1:99"));
    now += 800;
    direct.event(ev("kick:direct", "kick:follow:1:100"));
    expect(got.events.map((e) => e.id)).toEqual(["kick:follow:1:99"]);
  });

  test("same fingerprint from the same source with a new id is kept (two gifts in a row)", () => {
    const tt = fakeSource("tiktok", "tikfinity");
    bus.addSource(tt.source);
    tt.event(ev("tiktok:tikfinity", "g1", { type: "tiktokGift", amount: 1 }));
    now += 500;
    tt.event(ev("tiktok:tikfinity", "g2", { type: "tiktokGift", amount: 1 }));
    expect(got.events).toHaveLength(2);
  });

  test("different amount, recipient or user is not a near-duplicate", () => {
    const sb = fakeSource("twitch", "streamerbot");
    const direct = fakeSource("twitch", "direct");
    bus.addSource(sb.source);
    bus.addSource(direct.source);
    sb.event(ev("twitch:streamerbot", "a", { type: "cheer", amount: 100 }));
    direct.event(ev("twitch:direct", "b", { type: "cheer", amount: 200 }));
    sb.event(ev("twitch:streamerbot", "c", { type: "giftSub", recipient: user("twitch", "7") }));
    direct.event(ev("twitch:direct", "d", { type: "giftSub", recipient: user("twitch", "8") }));
    direct.event(
      ev("twitch:direct", "e", { type: "cheer", amount: 100, user: user("twitch", "2") }),
    );
    expect(got.events).toHaveLength(5);
  });

  test("near-duplicate outside the window is kept", () => {
    const sb = fakeSource("kick", "streamerbot");
    const direct = fakeSource("kick", "direct");
    bus.addSource(sb.source);
    bus.addSource(direct.source);
    sb.event(ev("kick:streamerbot", "a"));
    now += 10_001;
    direct.event(ev("kick:direct", "b"));
    expect(got.events).toHaveLength(2);
  });
});

describe("read and action source per platform", () => {
  test("a selected read source filters the platform's other sources", () => {
    const sb = fakeSource("kick", "streamerbot");
    const direct = fakeSource("kick", "direct");
    const tt = fakeSource("tiktok", "tikfinity");
    bus.addSource(sb.source);
    bus.addSource(direct.source);
    bus.addSource(tt.source);
    bus.setReadSource("kick", "kick:direct");
    sb.message(msg("kick:streamerbot", "a"));
    sb.event(ev("kick:streamerbot", "e1"));
    sb.stats({ platform: "kick", viewers: 1, updatedAt: 0 });
    sb.del({
      scope: "user",
      userId: "1",
      platform: "kick",
      sourceId: "kick:streamerbot",
      timestamp: 0,
    });
    direct.message(msg("kick:direct", "b"));
    tt.message(msg("tiktok:tikfinity", "c"));
    expect(got.messages.map((m) => m.id)).toEqual(["kick:b", "tiktok:c"]);
    expect(got.events).toEqual([]);
    expect(got.stats).toEqual([]);
    expect(got.deletions).toEqual([]);
    bus.setReadSource("kick", undefined);
    sb.message(msg("kick:streamerbot", "d"));
    expect(got.messages.map((m) => m.id)).toContain("kick:d");
  });

  test("action source: selected, else first registered of the platform", () => {
    const sb = fakeSource("kick", "streamerbot");
    const direct = fakeSource("kick", "direct");
    expect(bus.actionSource("kick")).toBeUndefined();
    bus.addSource(sb.source);
    const removeDirect = bus.addSource(direct.source);
    expect(bus.actionSource("kick")).toBe(sb.source);
    bus.setActionSource("kick", "kick:direct");
    expect(bus.actionSource("kick")).toBe(direct.source);
    removeDirect();
    expect(bus.actionSource("kick")).toBe(sb.source);
    expect(bus.actionSource("twitch")).toBeUndefined();
  });
});

describe("deletions", () => {
  test("scope message marks that message deleted", () => {
    const tw = fakeSource("twitch", "streamerbot");
    bus.addSource(tw.source);
    tw.message(msg("twitch:streamerbot", "a"));
    tw.message(msg("twitch:streamerbot", "b"));
    tw.del({
      scope: "message",
      messageId: "twitch:a",
      platform: "twitch",
      sourceId: "twitch:streamerbot",
      timestamp: 0,
    });
    expect(got.deletions).toHaveLength(1);
    expect(got.deletions[0]?.[1].map((m) => [m.id, m.deleted])).toEqual([["twitch:a", true]]);
    expect(got.messages[0]?.deleted).toBeUndefined(); // emitted copies are not mutated
  });

  test("scope user marks every buffered message of that user on that platform", () => {
    const tt = fakeSource("tiktok", "tikfinity");
    const kick = fakeSource("kick", "streamerbot");
    bus.addSource(tt.source);
    bus.addSource(kick.source);
    tt.message(msg("tiktok:tikfinity", "a", "9"));
    tt.message(msg("tiktok:tikfinity", "b", "2"));
    kick.message(msg("kick:streamerbot", "c", "9"));
    tt.del({
      scope: "user",
      userId: "9",
      platform: "tiktok",
      sourceId: "tiktok:tikfinity",
      timestamp: 0,
    });
    expect(got.deletions[0]?.[1].map((m) => m.id)).toEqual(["tiktok:a"]);
  });

  test("history keeps only the last N messages", () => {
    const tw = fakeSource("twitch", "streamerbot");
    bus.addSource(tw.source);
    for (const id of ["a", "b", "c", "d"]) tw.message(msg("twitch:streamerbot", id));
    tw.del({
      scope: "user",
      userId: "1",
      platform: "twitch",
      sourceId: "twitch:streamerbot",
      timestamp: 0,
    });
    expect(got.deletions[0]?.[1].map((m) => m.id)).toEqual(["twitch:b", "twitch:c", "twitch:d"]);
  });

  test("the same deletion from two sources is emitted once; unknown targets still emit", () => {
    const sb = fakeSource("twitch", "streamerbot");
    const direct = fakeSource("twitch", "direct");
    bus.addSource(sb.source);
    bus.addSource(direct.source);
    const d = { scope: "user", userId: "5", platform: "twitch", timestamp: 0 } as const;
    sb.del({ ...d, sourceId: "twitch:streamerbot" });
    direct.del({ ...d, sourceId: "twitch:direct" });
    expect(got.deletions).toHaveLength(1);
    expect(got.deletions[0]?.[1]).toEqual([]);
  });
});

describe("stream info (#311)", () => {
  test("forwards stream info from the read source only, and stops on removal", () => {
    const bus = createBus();
    const sb = fakeSource("twitch", "streamerbot");
    const direct = fakeSource("twitch", "direct");
    const got: StreamInfoUpdate[] = [];
    bus.onStreamInfo((i) => got.push(i));
    const off = bus.addSource(sb.source);
    bus.addSource(direct.source);
    bus.setReadSource("twitch", "twitch:streamerbot");
    const info = { platform: "twitch" as const, category: "Celeste", updatedAt: 1 };
    sb.info(info);
    direct.info({ ...info, category: "Other" });
    expect(got).toEqual([info]);
    off();
    sb.info(info);
    expect(got).toHaveLength(1);
  });
});

describe("deletions (#512)", () => {
  test("a repeated user purge removes the messages that arrived after the first one", () => {
    const tw = fakeSource("twitch", "streamerbot");
    bus.addSource(tw.source);
    const d = {
      scope: "user",
      userId: "1",
      platform: "twitch",
      sourceId: "twitch:streamerbot",
      timestamp: 0,
    } as const;
    tw.message(msg("twitch:streamerbot", "a"));
    tw.del(d);
    tw.message(msg("twitch:streamerbot", "b"));
    tw.del(d);
    tw.del(d); // nothing left to remove: a duplicate
    expect(got.deletions.map(([, a]) => a.map((m) => m.id))).toEqual([["twitch:a"], ["twitch:b"]]);
  });
});
