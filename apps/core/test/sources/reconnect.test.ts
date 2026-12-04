// SPDX-License-Identifier: AGPL-3.0-only
import type { ConnectionStatus, Message } from "@hypedesk/shared";
import { describe, expect, test } from "vitest";
import { MessageError } from "../../src/messages.ts";
import {
  backoffDelay,
  createReconnector,
  FatalConnectionError,
  type Timers,
} from "../../src/sources/reconnect.ts";

/** Manual clock: `advance(ms)` runs due timers in order. */
function fakeTimers(): Timers & { advance(ms: number): Promise<void>; pending(): number[] } {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimeout(fn, ms) {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id as number);
    },
    pending: () => [...timers.values()].map((t) => t.at - now),
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()]
          .filter(([, t]) => t.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
        await flush();
      }
      now = end;
      await flush();
    },
  };
}

const flush = () => new Promise<void>((r) => setImmediate(r));

/** Scriptable connection: each `open` call takes the next outcome. */
function fakeConnection(outcomes: Array<"ok" | Error>) {
  let drop: ((reason?: string) => void) | undefined;
  let opens = 0;
  let closes = 0;
  return {
    get opens() {
      return opens;
    },
    get closes() {
      return closes;
    },
    drop: (reason?: string) => drop?.(reason),
    async open(onClose: (reason?: string) => void) {
      opens++;
      const next = outcomes.shift() ?? "ok";
      if (next instanceof Error) throw next;
      drop = onClose;
      return () => {
        closes++;
      };
    },
  };
}

function setup(outcomes: Array<"ok" | Error> = []) {
  const timers = fakeTimers();
  const conn = fakeConnection(outcomes);
  const r = createReconnector({ open: conn.open, timers, random: () => 0 });
  const log: Array<[ConnectionStatus, Message | undefined]> = [];
  r.onStatus((s, d) => log.push([s, d]));
  return { timers, conn, r, log, statuses: () => log.map(([s]) => s) };
}

describe("backoffDelay", () => {
  test("starts at 2 s, doubles, caps the base at 30 s, adds up to 50 % jitter", () => {
    expect(backoffDelay(0, () => 0)).toBe(2000);
    expect(backoffDelay(1, () => 0)).toBe(4000);
    expect(backoffDelay(3, () => 0)).toBe(16000);
    expect(backoffDelay(10, () => 0)).toBe(30000);
    expect(backoffDelay(0, () => 0.999)).toBeCloseTo(2999, 0);
    expect(backoffDelay(10, () => 1)).toBe(45000);
  });
});

describe("createReconnector", () => {
  test("connects and reports connecting → connected", async () => {
    const { r, statuses, conn } = setup();
    await r.connect();
    expect(statuses()).toEqual(["connecting", "connected"]);
    expect(r.status).toBe("connected");
    expect(conn.opens).toBe(1);
  });

  test("a drop schedules retries with growing delays and readable detail", async () => {
    const { r, log, conn, timers } = setup(["ok", new Error("ECONNREFUSED"), "ok"]);
    await r.connect();
    conn.drop("socket closed");
    await flush();
    expect(log.at(-1)).toEqual([
      "reconnecting",
      {
        code: "connection.retryingCause",
        params: { cause: "connection.closed", reason: "socket closed", seconds: 2, attempt: 1 },
      },
    ]);
    await timers.advance(2000);
    expect(log.at(-1)).toEqual([
      "reconnecting",
      {
        code: "connection.retryingCause",
        params: { cause: "error.raw", text: "ECONNREFUSED", seconds: 4, attempt: 2 },
      },
    ]);
    await timers.advance(3999);
    expect(conn.opens).toBe(2);
    await timers.advance(1);
    expect(conn.opens).toBe(3);
    expect(r.status).toBe("connected");
  });

  test("backoff resets after a successful reconnection", async () => {
    const { r, conn, timers, log } = setup(["ok", new Error("x"), "ok"]);
    await r.connect();
    conn.drop();
    await flush();
    await timers.advance(2000 + 4000);
    expect(r.status).toBe("connected");
    conn.drop();
    await flush();
    expect(log.at(-1)?.[1]).toEqual({
      code: "connection.retrying",
      params: { seconds: 2, attempt: 1 },
    });
  });

  test("a coded open error becomes the cause, its params alongside", async () => {
    const { r, log } = setup([
      new MessageError("source.unreachable", { service: "S", url: "ws://x" }),
    ]);
    await r.connect();
    expect(log.at(-1)).toEqual([
      "reconnecting",
      {
        code: "connection.retryingCause",
        params: {
          cause: "source.unreachable",
          service: "S",
          url: "ws://x",
          seconds: 2,
          attempt: 1,
        },
      },
    ]);
  });

  test("a failed first attempt retries instead of rejecting", async () => {
    const { r, timers, conn } = setup([new Error("ECONNREFUSED"), "ok"]);
    await expect(r.connect()).resolves.toBeUndefined();
    expect(r.status).toBe("reconnecting");
    await timers.advance(2000);
    expect(conn.opens).toBe(2);
    expect(r.status).toBe("connected");
  });

  test("onClose fired before open rejects (WebSocket error → close) schedules one retry", async () => {
    const timers = fakeTimers();
    let late: ((reason?: string) => void) | undefined;
    const r = createReconnector({
      timers,
      random: () => 0,
      async open(onClose) {
        late = onClose;
        onClose("closed during open");
        throw new Error("ECONNREFUSED");
      },
    });
    await expect(r.connect()).resolves.toBeUndefined();
    late?.("close after reject");
    await flush();
    expect(r.status).toBe("reconnecting");
    expect(timers.pending()).toEqual([2000]);
  });

  test("a fatal error stops retrying and reports error with its message", async () => {
    const { r, log, timers } = setup([
      new FatalConnectionError("source.wrongPassword", { service: "S" }),
    ]);
    await r.connect();
    expect(log.at(-1)).toEqual([
      "error",
      { code: "source.wrongPassword", params: { service: "S" } },
    ]);
    expect(timers.pending()).toEqual([]);
  });

  test("disconnect cancels retries, closes, and ignores late closes", async () => {
    const { r, conn, timers, statuses } = setup(["ok"]);
    await r.connect();
    const drop = conn.drop;
    await r.disconnect();
    expect(conn.closes).toBe(1);
    expect(r.status).toBe("disconnected");
    drop("late");
    await flush();
    expect(r.status).toBe("disconnected");
    expect(timers.pending()).toEqual([]);
    expect(statuses().at(-1)).toBe("disconnected");
  });

  test("disconnect while waiting to retry cancels the timer", async () => {
    const { r, timers, conn } = setup([new Error("down")]);
    await r.connect();
    await r.disconnect();
    expect(timers.pending()).toEqual([]);
    await timers.advance(60000);
    expect(conn.opens).toBe(1);
  });

  test("manual reconnect: connect() while waiting retries now with a fresh backoff", async () => {
    const { r, timers, conn } = setup([new Error("a"), new Error("b"), "ok"]);
    await r.connect();
    await timers.advance(2000);
    expect(timers.pending()).toEqual([4000]);
    await r.connect();
    expect(conn.opens).toBe(3);
    expect(r.status).toBe("connected");
    expect(timers.pending()).toEqual([]);
  });

  test("manual reconnect: disconnect() + connect() opens a new connection", async () => {
    const { r, conn, statuses } = setup(["ok", "ok"]);
    await r.connect();
    await r.disconnect();
    await r.connect();
    expect(conn.opens).toBe(2);
    expect(statuses()).toEqual([
      "connecting",
      "connected",
      "disconnected",
      "connecting",
      "connected",
    ]);
  });

  test("connect() while connected is a no-op", async () => {
    const { r, conn } = setup(["ok"]);
    await r.connect();
    await r.connect();
    expect(conn.opens).toBe(1);
  });

  test("unsubscribed listeners stop receiving statuses", async () => {
    const { r } = setup();
    const seen: ConnectionStatus[] = [];
    const off = r.onStatus((s) => seen.push(s));
    off();
    await r.connect();
    expect(seen).toEqual([]);
  });
});
