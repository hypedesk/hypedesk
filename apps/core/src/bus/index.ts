// SPDX-License-Identifier: AGPL-3.0-only
// Event bus (BRIEF §4, #23): routes every source into one stream, deduplicates sources of the
// same platform and applies deletions. No I/O; source lifecycle is owned elsewhere.
import type {
  ChatMessage,
  DataSource,
  MessageDeletion,
  Platform,
  Poll,
  StreamEvent,
  StreamInfoUpdate,
  Unsubscribe,
  ViewerStats,
} from "@hypedesk/shared";

export interface BusOptions {
  /** Clock in ms; injectable for tests. */
  now?: () => number;
  /** Dedupe window in ms, measured on the bus clock (receive time). */
  windowMs?: number;
  /** Chat messages kept to apply deletions. */
  historySize?: number;
}

export type DeletionListener = (d: MessageDeletion, affected: ChatMessage[]) => void;

export interface Bus {
  addSource(source: DataSource): Unsubscribe;
  /** `undefined` = read every source of the platform (deduplicated). */
  setReadSource(platform: Platform, sourceId: string | undefined): void;
  setActionSource(platform: Platform, sourceId: string | undefined): void;
  /** Selected action source if registered, else the first registered one of the platform. */
  actionSource(platform: Platform): DataSource | undefined;
  onMessage(cb: (m: ChatMessage) => void): Unsubscribe;
  onEvent(cb: (e: StreamEvent) => void): Unsubscribe;
  onStats(cb: (s: ViewerStats) => void): Unsubscribe;
  onDelete(cb: DeletionListener): Unsubscribe;
  /** Category and title per platform (#311), from the read source. */
  onStreamInfo(cb: (i: StreamInfoUpdate) => void): Unsubscribe;
  /** Polls and predictions (#61), from the read source. */
  onPoll(cb: (p: Poll) => void): Unsubscribe;
}

/** Keys seen within a time window. Map insertion order = arrival order, so expiry pops the front. */
function windowed<V>(now: () => number, windowMs: number) {
  const seen = new Map<string, { at: number; value: V }>();
  return {
    get(key: string) {
      const t = now();
      for (const [k, e] of seen) {
        if (t - e.at <= windowMs) break;
        seen.delete(k);
      }
      return seen.get(key)?.value;
    },
    set(key: string, value: V) {
      seen.delete(key);
      seen.set(key, { at: now(), value });
    },
  };
}

function listeners<A extends unknown[]>() {
  const set = new Set<(...args: A) => void>();
  return {
    on(cb: (...args: A) => void): Unsubscribe {
      set.add(cb);
      return () => set.delete(cb);
    },
    emit(...args: A) {
      for (const cb of set) cb(...args);
    },
  };
}

// Same event via two sources whose synthetic ids differ (id scheme or time bucket boundary).
const fingerprint = (e: StreamEvent) =>
  [e.platform, e.type, e.user?.id ?? "", e.recipient?.id ?? "", e.amount ?? ""].join("|");

export function createBus({
  now = Date.now,
  windowMs = 10_000,
  historySize = 1000,
}: BusOptions = {}): Bus {
  const sources = new Map<string, DataSource>();
  const read = new Map<Platform, string>();
  const action = new Map<Platform, string>();
  const ids = windowed<true>(now, windowMs);
  const prints = windowed<string>(now, windowMs); // fingerprint → sourceId
  const deletions = windowed<true>(now, windowMs);
  const history = new Map<string, ChatMessage>();
  const out = {
    message: listeners<[ChatMessage]>(),
    event: listeners<[StreamEvent]>(),
    stats: listeners<[ViewerStats]>(),
    del: listeners<Parameters<DeletionListener>>(),
    info: listeners<[StreamInfoUpdate]>(),
    poll: listeners<[Poll]>(),
  };

  const reads = (s: DataSource) => (read.get(s.platform) ?? s.id) === s.id;

  // Message ids carry the platform (`<platform>:<nativeId>`); event ids may not, so events add it.
  const firstSight = (key: string) => {
    if (ids.get(key)) return false;
    ids.set(key, true);
    return true;
  };

  function onMessage(s: DataSource, m: ChatMessage) {
    if (!reads(s) || !firstSight(`m|${m.id}`)) return;
    history.delete(m.id);
    history.set(m.id, m);
    if (history.size > historySize) history.delete(history.keys().next().value as string);
    out.message.emit(m);
  }

  function onEvent(s: DataSource, e: StreamEvent) {
    if (!reads(s)) return;
    const fp = fingerprint(e);
    const from = prints.get(fp);
    if (from !== undefined && from !== s.id) return;
    if (!firstSight(`e|${e.platform}|${e.id}`)) return;
    prints.set(fp, s.id);
    out.event.emit(e);
  }

  function onDelete(s: DataSource, d: MessageDeletion) {
    if (!reads(s)) return;
    const target = d.scope === "message" ? d.messageId : d.userId;
    const key = `${d.platform}|${d.scope}|${target}`;
    const affected: ChatMessage[] = [];
    for (const m of history.values()) {
      const hit =
        d.scope === "message"
          ? m.id === d.messageId
          : m.platform === d.platform && m.user.id === d.userId;
      if (!hit || m.deleted) continue;
      const marked = { ...m, deleted: true };
      history.set(m.id, marked); // same key: keeps order
      affected.push(marked);
    }
    // A repeat only counts as a duplicate when it removes nothing new: a second purge of the
    // same user must still clear the messages that arrived since the first (#512).
    if (deletions.get(key) && !affected.length) return;
    deletions.set(key, true);
    out.del.emit(d, affected);
  }

  return {
    addSource(s) {
      sources.set(s.id, s);
      const offs = [
        s.onMessage((m) => onMessage(s, m)),
        s.onEvent((e) => onEvent(s, e)),
        s.onStats((st) => reads(s) && out.stats.emit(st)),
        s.onDelete?.((d) => onDelete(s, d)),
        s.onStreamInfo?.((i) => reads(s) && out.info.emit(i)),
        s.onPoll?.((p) => reads(s) && out.poll.emit(p)),
      ];
      return () => {
        for (const off of offs) off?.();
        if (sources.get(s.id) === s) sources.delete(s.id);
      };
    },
    setReadSource: (p, id) => (id === undefined ? read.delete(p) : read.set(p, id)),
    setActionSource: (p, id) => (id === undefined ? action.delete(p) : action.set(p, id)),
    actionSource(p) {
      const chosen = sources.get(action.get(p) ?? "");
      if (chosen?.platform === p) return chosen;
      for (const s of sources.values()) if (s.platform === p) return s;
      return undefined;
    },
    onMessage: out.message.on,
    onEvent: out.event.on,
    onStats: out.stats.on,
    onDelete: out.del.on,
    onStreamInfo: out.info.on,
    onPoll: out.poll.on,
  };
}
