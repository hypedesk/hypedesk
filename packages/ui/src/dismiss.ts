// SPDX-License-Identifier: AGPL-3.0-only
// Escape and focus return for every overlay surface (#342): one hook instead of a listener each.
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useEffectEvent } from "react";

/** Open surfaces, innermost last: Escape closes only the innermost. */
const open: object[] = [];

/**
 * Escape anywhere in the document closes the surface, unless something inside already handled it
 * (`preventDefault`, e.g. a rename field). When it closes and focus was lost with it, focus goes
 * back to what had it when the surface opened, or to `fallback()` when that element is gone too
 * (the layout manager replaces the whole dashboard). Without `onClose` the hook does nothing.
 */
export function useDismiss(onClose?: () => void, fallback?: () => HTMLElement | null) {
  const close = useEffectEvent(() => onClose?.());
  const back = useEffectEvent(() => fallback?.());
  const active = !!onClose;
  useEffect(() => {
    if (!active) return;
    const self = {};
    open.push(self);
    const opener = document.activeElement;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || open.at(-1) !== self) return;
      e.preventDefault();
      close();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      open.splice(open.indexOf(self), 1);
      // Focus moved on its own (a click elsewhere): leave it there.
      const now = document.activeElement;
      if (now && now !== document.body && now.isConnected) return;
      const usable =
        opener instanceof HTMLElement && opener !== document.body && opener.isConnected;
      (usable ? opener : back())?.focus();
    };
  }, [active]);
}

export const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** A modal's `onKeyDown`: Tab and Shift+Tab wrap around inside it. */
export function trapFocus(e: ReactKeyboardEvent<HTMLElement>) {
  if (e.key !== "Tab") return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const edge = e.shiftKey ? items[0] : items.at(-1);
  if (!edge || document.activeElement !== edge) return;
  e.preventDefault();
  (e.shiftKey ? items.at(-1) : items[0])?.focus();
}
