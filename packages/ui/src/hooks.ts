// SPDX-License-Identifier: AGPL-3.0-only
// Small shared hooks for stores and clocks.
import { useEffect, useState, useSyncExternalStore } from "react";

/** Anything with `subscribe` and `get`, like the widget-sdk `Store`. */
export interface Readable<T> {
  subscribe(listener: () => void): () => void;
  get(): T;
}

/** The store's current value; re-renders when it changes. */
export const useStore = <T>(store: Readable<T>): T =>
  useSyncExternalStore(store.subscribe, store.get);

/** `Date.now()`, refreshed every `ms` while `active` (and right when it turns active). */
export function useNow(ms = 1000, active = true): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms, active]);
  return now;
}
