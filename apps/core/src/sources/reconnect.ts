// SPDX-License-Identifier: AGPL-3.0-only
// Generic reconnection with exponential backoff (#25). A source wraps its
// single-connection `open()` with it and delegates connect/disconnect/onStatus.
import type { ConnectionStatus, Message, Unsubscribe } from "@hypedesk/shared";
import { MessageError, toMessage } from "../messages.ts";

/** Thrown by `open()` when retrying cannot help (e.g. bad credentials). */
export class FatalConnectionError extends MessageError {}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export interface ReconnectorOptions {
  /**
   * Opens one connection. Resolves once it is open, with a function that closes it.
   * Must call `onClose(reason)` if the connection drops later. Rejects if opening fails.
   */
  open(onClose: (reason?: string) => void): Promise<() => void | Promise<void>>;
  timers?: Timers;
  random?: () => number;
}

export interface Reconnector {
  readonly status: ConnectionStatus;
  /** Never rejects on connection failure: the status carries it. While waiting to retry, retries now. */
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  onStatus(cb: (s: ConnectionStatus, detail?: Message) => void): Unsubscribe;
}

const INITIAL_MS = 2000; // ≥ 2 s: an immediate TikTok retry hits DEVICE_BLOCKED (spike #6)
const MAX_BASE_MS = 30000;
const JITTER = 0.5;

/** Delay before retry number `attempt` (0-based): 2 s doubling, base capped at 30 s, plus 0–50 % jitter. */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(MAX_BASE_MS, INITIAL_MS * 2 ** attempt);
  return base + base * JITTER * random();
}

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export function createReconnector(opts: ReconnectorOptions): Reconnector {
  const timers = opts.timers ?? defaultTimers;
  const random = opts.random ?? Math.random;
  const listeners = new Set<(s: ConnectionStatus, detail?: Message) => void>();
  let status: ConnectionStatus = "disconnected";
  let attempt = 0;
  let timer: unknown;
  let close: (() => void | Promise<void>) | undefined;
  let inFlight: Promise<void> | undefined;
  // Bumped by disconnect(): callbacks from an older session are ignored.
  let session = 0;

  const emit = (s: ConnectionStatus, detail?: Message) => {
    status = s;
    for (const cb of listeners) cb(s, detail);
  };

  const cancelTimer = () => {
    if (timer !== undefined) timers.clearTimeout(timer);
    timer = undefined;
  };

  /** `cause`: why the connection was lost, if known. Its code and params go into the detail. */
  const scheduleRetry = (cause: Message | undefined, mine: number) => {
    const ms = backoffDelay(attempt, random);
    attempt++;
    const retry = { seconds: Math.round(ms / 1000), attempt };
    emit(
      "reconnecting",
      cause
        ? {
            code: "connection.retryingCause",
            params: { cause: cause.code, ...cause.params, ...retry },
          }
        : { code: "connection.retrying", params: retry },
    );
    timer = timers.setTimeout(() => {
      timer = undefined;
      if (mine === session) void tryOpen();
    }, ms);
  };

  const tryOpen = (): Promise<void> => {
    const mine = session;
    inFlight = (async () => {
      // Set only once open() resolves: a close fired during open() or after it
      // rejects (WebSocket "error" then "close") is ignored; the catch retries.
      let closeFn: (() => void | Promise<void>) | undefined;
      try {
        closeFn = await opts.open((reason) => {
          if (mine !== session || !closeFn || close !== closeFn) return;
          close = undefined;
          scheduleRetry(
            reason ? { code: "connection.closed", params: { reason } } : undefined,
            mine,
          );
        });
        if (mine !== session) {
          await closeFn(); // disconnect() ran while opening
          return;
        }
        close = closeFn;
        attempt = 0;
        emit("connected");
      } catch (err) {
        if (mine !== session) return;
        if (err instanceof FatalConnectionError) emit("error", toMessage(err));
        else scheduleRetry(toMessage(err), mine);
      } finally {
        inFlight = undefined;
      }
    })();
    return inFlight;
  };

  return {
    get status() {
      return status;
    },
    async connect() {
      if (inFlight) return inFlight;
      if (status === "connected") return;
      if (timer !== undefined) {
        // Manual retry while waiting: go now, with a fresh backoff.
        cancelTimer();
        attempt = 0;
      } else {
        emit("connecting");
      }
      return tryOpen();
    },
    async disconnect() {
      session++;
      cancelTimer();
      attempt = 0;
      const c = close;
      close = undefined;
      inFlight = undefined;
      if (c) await c();
      emit("disconnected");
    },
    onStatus(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
}
