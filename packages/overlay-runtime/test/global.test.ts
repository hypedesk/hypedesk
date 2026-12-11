// SPDX-License-Identifier: MIT
// Compile-time check of the author types in src/global.d.ts (run by `bun run typecheck`).
/// <reference path="../src/global.d.ts" />
import { expect, it } from "vitest";

it("types the window events and the HypeDesk global for authors", () => {
  const typed = () => {
    window.addEventListener("onWidgetLoad", (e) => {
      const duration: unknown = e.detail.fieldData.widgetDuration;
      const bits: number = e.detail.session.totals.bits;
      void [duration, bits, e.detail.instance.name];
    });
    window.addEventListener("onEventReceived", (e) => {
      if (e.detail.listener === "hypedesk:alert") void HypeDesk.resumeQueue();
      if (e.detail.listener === "message") void HypeDesk.sanitize(e.detail.event.data.text);
    });
    window.addEventListener("onSessionUpdate", (e) => void e.detail.session.goals);
  };
  expect(typed).toBeTypeOf("function");
});
