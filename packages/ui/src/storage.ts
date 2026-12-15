// SPDX-License-Identifier: AGPL-3.0-only
// localStorage can be missing, blocked (private mode) or a stub (Node), so every access is guarded.
export const storage = {
  /** The stored value, or null when there is none or storage is unavailable. */
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  /** Stores `value` (null removes the key). Blocked storage: the choice lasts until reload. */
  set(key: string, value: string | null): void {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // Nothing to do: callers keep their in-memory state.
    }
  },
};
