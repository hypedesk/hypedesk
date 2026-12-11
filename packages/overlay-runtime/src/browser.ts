// SPDX-License-Identifier: MIT
// Entry of the `/runtime.js` bundle (`RUNTIME_SCRIPT`): starts the runtime on the page and sets the
// `HypeDesk` global before `widget.js` runs.
import { createRuntime, type RuntimeEnv } from "./runtime.ts";

const init = document.getElementById("hypedesk-init")?.textContent;
let parsed: { instance?: { id: string; name: string; widgetId: string } } | undefined;
try {
  parsed = init ? JSON.parse(init) : undefined;
} catch {
  // A broken init block: the instance id still comes from the path.
}
Object.defineProperty(window, "HypeDesk", {
  value: createRuntime({
    window,
    location,
    init: parsed,
    // The DOM types its handlers with `this` and full events; the runtime needs only `data`/`code`.
    WebSocket: WebSocket as unknown as RuntimeEnv["WebSocket"],
    fetch: (url, init) => fetch(url, init),
  }),
  enumerable: true,
});
