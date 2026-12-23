// SPDX-License-Identifier: AGPL-3.0-only
// Alert queue (#59): turns bus events into on-stream alerts, one at a time. The core owns the queue
// and its timer, so the dashboard widget and every overlay instance show the same alert at once.
import {
  type Alert,
  type AlertConfig,
  type AlertState,
  Platform,
  type StreamEvent,
  StreamEventType,
  type Unsubscribe,
} from "@hypedesk/shared";
import type { Bus } from "../bus/index.ts";

export const DEFAULT_ALERT_CONFIG: AlertConfig = {
  types: Object.fromEntries(
    Platform.options.map((p) => [p, [...StreamEventType.options]]),
  ) as AlertConfig["types"],
  minDiamonds: 0,
  likeMilestone: 1000,
  durationMs: 6000,
  mergeMs: 3000,
};

// Gift bombs: Twitch community gifts arrive merged already (BRIEF §4); these catch the rest.
const MERGEABLE = new Set<StreamEvent["type"]>(["giftSub", "giftMembership"]);
const HISTORY_MAX = 50;
// ponytail: a follow-bot flood beyond this is dropped, not queued; raise it if real streams hit it.
const QUEUE_MAX = 500;
// Dedupe memory: past this many ids the oldest is forgotten (#513); a redelivery that late is not a risk.
const SEEN_MAX = 5000;

type Queued = Alert & { readyAt: number; mergeKey?: string; mergeUntil?: number };

export interface AlertQueueOptions {
  config?: AlertConfig;
  /** Called after every state change, e.g. to broadcast the `alerts` frame. */
  onChange?: (state: AlertState) => void;
  /** Time on screen for an alert, e.g. from its asset pack template (#281); undefined: the config's. */
  duration?: (alert: Alert) => number | undefined;
}

export interface AlertQueue {
  state(): AlertState;
  config(): AlertConfig;
  setConfig(config: AlertConfig): void;
  pause(): void;
  resume(): void;
  skip(): void;
  /** Ends the current alert early when it is still `play` (overlay widget hold, #308). */
  release(play: number): boolean;
  clear(): void;
  /** Queues a past alert next; false when the id is not in the history. */
  replay(id: string): boolean;
  /** Queues a test alert next (#281); it never enters the history. Every widget instance shows it. */
  test(event: StreamEvent): void;
  close(): void;
}

const noRaw = ({ raw: _, ...e }: StreamEvent): StreamEvent => e;

export function createAlertQueue(
  bus: Pick<Bus, "onEvent">,
  {
    config: initial = DEFAULT_ALERT_CONFIG,
    onChange = () => {},
    duration = () => undefined,
  }: AlertQueueOptions = {},
): AlertQueue {
  let config = initial;
  let paused = false;
  let play = 0;
  let current: AlertState["current"];
  let queue: Queued[] = [];
  const history: Alert[] = [];
  const seen = new Set<string>();
  const likes = new Map<Platform, number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let replays = 0;

  const strip = ({ readyAt: _, mergeKey: __, mergeUntil: ___, ...a }: Queued): Alert => a;
  const state = (): AlertState => ({
    paused,
    ...(current ? { current } : {}),
    queue: queue.map(strip),
    history: [...history],
  });
  const changed = () => onChange(state());

  // A timer start/end changes the current alert like any caller does, so it must send the state too (#513).
  const tick = () => {
    advance();
    changed();
  };

  /** Ends the current alert (if its time is up or it is skipped) and starts the next ready one. */
  function advance() {
    clearTimeout(timer);
    timer = undefined;
    const now = Date.now();
    if (current && current.endsAt <= now) {
      if (!current.alert.replay && !current.alert.test) {
        history.unshift(current.alert);
        history.length = Math.min(history.length, HISTORY_MAX);
      }
      current = undefined;
    }
    if (!current && !paused && queue[0]) {
      const head = queue[0];
      // A gift bomb waits for its merge window to close.
      if (head.readyAt > now) timer = setTimeout(tick, head.readyAt - now);
      else {
        queue.shift();
        const alert = strip(head);
        current = {
          alert,
          startedAt: now,
          endsAt: now + (duration(alert) ?? config.durationMs),
          play: ++play,
        };
      }
    }
    if (current) timer = setTimeout(tick, current.endsAt - now);
  }

  function enqueue(alert: Alert, readyAt = 0, mergeKey?: string, mergeUntil?: number) {
    if (queue.length >= QUEUE_MAX) return;
    queue.push({ ...alert, readyAt, mergeKey, mergeUntil });
    advance();
    changed();
  }

  function onEvent(raw: StreamEvent) {
    const key = `${raw.platform}|${raw.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value as string);
    const e = noRaw(raw);
    if (!config.types[e.platform].includes(e.type)) return;
    // Likes alert only on milestones of the session total (BRIEF §4 TikTok rules).
    if (e.type === "like") {
      const step = config.likeMilestone;
      const before = likes.get(e.platform) ?? 0;
      const after = before + (e.amount ?? 0);
      likes.set(e.platform, after);
      if (!step || Math.floor(after / step) === Math.floor(before / step)) return;
      const reached = Math.floor(after / step) * step;
      return enqueue({ id: `${key}|likes`, event: { ...e, amount: reached } });
    }
    if (e.type === "tiktokGift" && (e.amount ?? 0) < config.minDiamonds) return;
    if (MERGEABLE.has(e.type) && config.mergeMs > 0) {
      const now = Date.now();
      const mergeKey = `${e.platform}|${e.type}|${e.user?.id ?? ""}`;
      const into = queue.find((a) => a.mergeKey === mergeKey && (a.mergeUntil ?? 0) >= now);
      if (into) {
        const { recipient: _, ...merged } = into.event;
        into.event = { ...merged, amount: (into.event.amount ?? 1) + (e.amount ?? 1) };
        into.readyAt = into.mergeUntil = now + config.mergeMs;
        return changed();
      }
      return enqueue({ id: key, event: e }, now + config.mergeMs, mergeKey, now + config.mergeMs);
    }
    enqueue({ id: key, event: e });
  }

  const off: Unsubscribe = bus.onEvent(onEvent);

  return {
    state,
    config: () => config,
    setConfig(next) {
      config = next;
      changed();
    },
    pause() {
      paused = true;
      changed();
    },
    resume() {
      paused = false;
      advance();
      changed();
    },
    skip() {
      if (current) current = { ...current, endsAt: Date.now() };
      advance();
      changed();
    },
    release(p) {
      if (current?.play !== p) return false;
      current = { ...current, endsAt: Date.now() };
      advance();
      changed();
      return true;
    },
    clear() {
      queue = [];
      advance();
      changed();
    },
    replay(id) {
      const past = history.find((a) => a.id === id);
      if (!past) return false;
      queue.unshift({
        id: `${past.id}|replay${++replays}`,
        event: past.event,
        replay: true,
        readyAt: 0,
      });
      advance();
      changed();
      return true;
    },
    test(event) {
      queue.unshift({
        id: `test|${event.id}`,
        event: noRaw(event),
        test: true,
        readyAt: 0,
      });
      advance();
      changed();
    },
    close() {
      off();
      clearTimeout(timer);
    },
  };
}
