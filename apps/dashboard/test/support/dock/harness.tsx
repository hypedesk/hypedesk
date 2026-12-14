// SPDX-License-Identifier: AGPL-3.0-only
// Browser harness for the dock layout check (#159, #160): the real App over a fake core with every
// chat platform connected, so headers and the send box show their widest content.
import { createRoot } from "react-dom/client";
import { App } from "../../../src/app/App.tsx";
import { createCoreHost } from "../../../src/lib/core-host.ts";
import { type Language, setLanguage } from "../../../src/lib/i18n.ts";
import { createThemes } from "../../../src/lib/themes.ts";
import "../../../src/lib/fonts.ts";
import "../../../src/components/base.css";
import "../../../src/app/shell.css";

const send = { sendMessage: true };
const sources = ["twitch", "kick", "tiktok", "youtube"].map((platform) => ({
  id: `${platform}:fake`,
  platform,
  kind: platform === "tiktok" ? "tikfinity" : "streamerbot",
  capabilities: send,
  status: "connected",
}));

let socket: { onopen?: () => void; onmessage?: (e: { data: string }) => void } = {};
class FakeSocket {
  constructor() {
    socket = this as typeof socket;
    setTimeout(() => {
      socket.onopen?.();
      for (const [platform, viewers] of [
        ["twitch", 1234],
        ["kick", 567],
        ["tiktok", 8100],
      ] as const)
        socket.onmessage?.({
          data: JSON.stringify({
            type: "stats",
            data: { platform, viewers, updatedAt: 1, startedAt: Date.now() - 3_661_000 },
          }),
        });
    });
  }
  close() {}
}

const host = createCoreHost({
  base: location.origin,
  fetch: (async () => new Response(JSON.stringify(sources))) as never,
  WebSocket: FakeSocket as never,
});
const style = document.createElement("style");
document.head.append(style);
const themes = createThemes({
  base: location.origin,
  fetch: (async () => new Response(null, { status: 503 })) as never,
  apply: (css) => (style.textContent = css),
});
const lang = new URLSearchParams(location.search).get("lang");
if (lang) setLanguage(lang as Language);

createRoot(document.getElementById("root") as HTMLElement).render(
  <App host={host} coreAddress="127.0.0.1:4848" themes={themes} />,
);
