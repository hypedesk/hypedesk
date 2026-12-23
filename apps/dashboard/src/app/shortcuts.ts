// SPDX-License-Identifier: AGPL-3.0-only
// In-window keyboard shortcuts (#68): one registry of action → default combos → handler.
// Global shortcuts (while a game has focus) need the native shell (#232). Rebinding is a follow-up.

export interface Shortcut {
  /** Action id; the help overlay shows `shortcuts.actions.<id>`. */
  id: string;
  /** Default combos, as `comboOf` writes them: "E", "Shift+B", "Ctrl+/", "Alt+1"… */
  keys: readonly string[];
  /** Shown in the help overlay instead of `keys` (e.g. "Alt+1…9"). */
  label?: string;
  /** Also runs on auto-repeat (holding the key). Off by default: a held key must not act twice (#516). */
  repeat?: true;
  /** Runs the action. Return false to leave the key to the browser. */
  run(combo: string): unknown;
}

/**
 * The combo a key press stands for. Alt can turn a digit into another character (macOS), so digits
 * and letters come from the physical key then; Shift only shows on letters and named keys, since on
 * punctuation it is already in the character ("?", or "/" on a Spanish layout).
 */
export function comboOf(e: KeyboardEvent): string {
  const physical = /^(?:Digit|Key)(.)$/.exec(e.code)?.[1];
  const key = e.altKey && physical ? physical : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  const shift = e.shiftKey && (key.length > 1 || /^[A-Z]$/.test(key));
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", shift && "Shift", e.metaKey && "Meta", key]
    .filter(Boolean)
    .join("+");
}

/** True while the user is typing: then only Escape reaches the shortcuts. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

export function createShortcuts(list: readonly Shortcut[]) {
  return {
    list,
    /** A `keydown` listener. */
    handle(e: KeyboardEvent) {
      // Already handled, e.g. Escape closing an overlay (#342): one key, one action.
      if (e.defaultPrevented) return;
      const combo = comboOf(e);
      if (combo !== "Escape" && typing(e.target)) return;
      const shortcut = list.find((s) => s.keys.includes(combo));
      if (!shortcut || (e.repeat && !shortcut.repeat) || shortcut.run(combo) === false) return;
      e.preventDefault();
    },
  };
}
