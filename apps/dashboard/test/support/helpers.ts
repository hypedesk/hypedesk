// SPDX-License-Identifier: AGPL-3.0-only
// Shared helpers for the dashboard DOM tests.
import { act } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { onTestFinished, vi } from "vitest";
import { CoreApiContext } from "../../src/lib/core-api.tsx";

/** `render` options that put the component on a fake core: `render(<X />, withCore(fetch))`. */
export const withCore = (fetch: typeof globalThis.fetch, base = "http://127.0.0.1:4848") => ({
  wrapper: ({ children }: { children: ReactNode }) =>
    createElement(CoreApiContext, { value: { base, fetch } }, children),
});

/** Let pending promises and timers flush inside `act`. */
export const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

/**
 * happy-dom has no layout: give elements a 400 px width, `role="log"` a 600 px viewport and every
 * other row `rowHeight`. Call from `beforeAll`; pair with `vi.restoreAllMocks()` +
 * `vi.unstubAllGlobals()` in `afterAll`.
 */
export function mockLayout(rowHeight = 28) {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(rowHeight);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return { width: 400, height: this.getAttribute("role") === "log" ? 600 : rowHeight } as DOMRect;
  });
  // Its callbacks report 0 × 0 in happy-dom.
  vi.stubGlobal("ResizeObserver", undefined);
}

/** Replace `navigator.clipboard` for the current test and restore it when the test ends. */
export function stubClipboard(clipboard: Partial<Clipboard>) {
  const own = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  onTestFinished(() => {
    if (own) Object.defineProperty(navigator, "clipboard", own);
    else Reflect.deleteProperty(navigator, "clipboard");
  });
}
