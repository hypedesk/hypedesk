// SPDX-License-Identifier: AGPL-3.0-only
// Undo/redo for layout edits (#374): snapshots of the whole `Layout`, which is small and is the
// source of truth (dockview's own layoutHistory is an enterprise module).

/** How many steps back an edit session keeps. */
export const HISTORY_LIMIT = 50;

export interface History<T> {
  /** Older values, oldest first. */
  past: T[];
  /** Undone values, the next one to redo last. */
  future: T[];
}

export const emptyHistory = <T>(): History<T> => ({ past: [], future: [] });

/** Remembers `previous` before a change; a new change drops whatever was undone. */
export const record = <T>(h: History<T>, previous: T): History<T> => ({
  past: [...h.past, previous].slice(-HISTORY_LIMIT),
  future: [],
});

/** The value before `current`, or undefined when there is nothing to undo. */
export function undo<T>(h: History<T>, current: T) {
  if (h.past.length === 0) return undefined;
  return {
    value: h.past[h.past.length - 1] as T,
    history: { past: h.past.slice(0, -1), future: [...h.future, current] },
  };
}

/** The value an undo replaced, or undefined when there is nothing to redo. */
export function redo<T>(h: History<T>, current: T) {
  if (h.future.length === 0) return undefined;
  return {
    value: h.future[h.future.length - 1] as T,
    history: { past: [...h.past, current], future: h.future.slice(0, -1) },
  };
}
