// SPDX-License-Identifier: MIT
// Types for widget authors: `/// <reference types="@hypedesk/overlay-runtime/global" />` in
// widget.js (with `// @ts-check`) or a `.ts` source types `HypeDesk` and the window events.
import type { ListenerEvent } from "./listeners.ts";
import type { HypeDeskApi, SessionUpdateDetail, WidgetLoadDetail } from "./runtime.ts";

declare global {
  var HypeDesk: HypeDeskApi;
  interface WindowEventMap {
    onWidgetLoad: CustomEvent<WidgetLoadDetail>;
    onEventReceived: CustomEvent<ListenerEvent>;
    onSessionUpdate: CustomEvent<SessionUpdateDetail>;
  }
}
