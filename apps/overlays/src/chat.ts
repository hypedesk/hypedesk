// SPDX-License-Identifier: AGPL-3.0-only
// Chat overlay for OBS Browser Sources (#50). The core serves one self-contained page at
// `/overlay/chat`: theme CSS + a tiny inline client that reads `/api/ws`. No framework, no bundle.
import { createHash } from "node:crypto";
import { Platform } from "@hypedesk/shared";
import { neutral, type Theme, toCss } from "@hypedesk/theme-kit";
import { createI18n, overlayLanguage } from "./i18n.ts";

export interface ChatConfig {
  /** Platforms to show; empty shows all. */
  platforms: string[];
  /** Messages kept on screen. */
  max: number;
}

/**
 * Browser-side client. It is shipped as `chatClient.toString()`, so it must stay
 * self-contained: no imports, no outer variables, only browser globals.
 */
export function chatClient(config: ChatConfig): void {
  const list = document.getElementById("chat") as HTMLElement;
  // Emote URLs come from chat: only absolute https URLs become images.
  const httpsUrl = (raw?: string) => {
    try {
      const url = new URL(raw ?? "");
      return url.protocol === "https:" ? url.href : null;
    } catch {
      return null;
    }
  };
  const fragmentNode = (f: {
    type: string;
    text?: string;
    name?: string;
    imageUrl?: string;
    login?: string;
  }) => {
    const src = f.type === "emote" ? httpsUrl(f.imageUrl) : null;
    if (src) {
      const img = document.createElement("img");
      img.className = "emote";
      img.src = src;
      img.alt = f.name ?? "";
      return img;
    }
    if (f.type === "mention") return document.createTextNode(`@${f.login}`);
    return document.createTextNode(f.text ?? f.name ?? "");
  };
  const add = (m: {
    id: string;
    platform: string;
    text: string;
    user: { id: string; displayName: string };
    fragments: { type: string }[];
    deleted?: boolean;
  }) => {
    if (config.platforms.length && !config.platforms.includes(m.platform)) return;
    // The core replays the session on every (re)connect: skip what is shown, drop what was deleted.
    const shown = ([...list.children] as HTMLElement[]).find((li) => li.dataset.id === m.id);
    if (m.deleted) shown?.remove();
    if (m.deleted || shown) return;
    const li = document.createElement("li");
    li.dataset.id = m.id;
    li.dataset.platform = m.platform;
    li.dataset.user = m.user.id;
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = m.user.displayName;
    li.append(name);
    if (m.fragments.length) for (const f of m.fragments) li.append(fragmentNode(f));
    else li.append(m.text);
    list.append(li);
    while (list.children.length > config.max) list.firstElementChild?.remove();
  };
  const remove = (d: { scope: string; platform: string; messageId?: string; userId?: string }) => {
    for (const li of [...list.children] as HTMLElement[]) {
      const hit =
        d.scope === "message"
          ? li.dataset.id === d.messageId
          : li.dataset.platform === d.platform && li.dataset.user === d.userId;
      if (hit) li.remove();
    }
  };
  const connect = () => {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${scheme}://${location.host}/api/ws`);
    ws.onmessage = (e) => {
      const { type, data } = JSON.parse(String(e.data));
      if (type === "message") add(data);
      else if (type === "delete") remove(data.deletion);
      // The page carries the theme's CSS, so a new active theme takes a reload (issue 262).
      else if (type === "changed" && data.what === "theme") location.reload();
    };
    // The core may restart while OBS keeps the source open.
    ws.onclose = () => setTimeout(connect, 2000);
  };
  connect();
}

const SCRIPT = `(${chatClient})(JSON.parse(document.getElementById("config").textContent));`;

/** Header for an overlay page: only its inline `script` runs, and it only talks to its own origin. */
/** `self` also allows images, fonts and media from the core's origin (asset packs, issue 281). */
export const overlayCsp = (script: string, self = false) =>
  [
    "default-src 'none'",
    `script-src 'sha256-${createHash("sha256").update(script).digest("base64")}'`,
    "style-src 'unsafe-inline'",
    self ? "img-src 'self' https:" : "img-src https:",
    self ? "font-src 'self' https: data:" : "font-src https: data:",
    ...(self ? ["media-src 'self'"] : []),
    "connect-src 'self'",
  ].join("; ");

export const CHAT_CSP = overlayCsp(SCRIPT);

const STYLE = `
html, body { margin: 0; background: var(--color-overlay-bg); }
#chat {
  box-sizing: border-box; height: 100vh; margin: 0; padding: 8px; list-style: none;
  display: flex; flex-direction: column; justify-content: flex-end; gap: 6px; overflow: hidden;
  font-family: var(--font-overlay); font-size: var(--text-overlay); line-height: 1.35;
  color: var(--color-overlay-text);
}
#chat > li {
  padding: 4px 8px; overflow-wrap: anywhere;
  background: var(--color-overlay-message-bg); border-radius: var(--radius-overlay);
  border-left: 3px solid var(--color-accent);
}
${Platform.options.map((p) => `#chat > li[data-platform="${p}"] { border-left-color: var(--color-platform-${p}, var(--color-accent)); }`).join("\n")}
.name { font-weight: 600; margin-right: 0.4em; }
.emote { height: 1.4em; vertical-align: middle; }
/* Vertical (9:16) canvas: keep clear of the platform UI on the right and at the bottom (issue 262). */
body[data-canvas="v"] #chat { padding: 8px 15vw 20vh 8px; }
`;

// `<` can't close the JSON block early.
export const scriptJson = (value: unknown) => JSON.stringify(value).replaceAll("<", "\\u003c");

/** `canvas=v` is an Aitum Vertical (9:16) canvas; anything else is the main one (issue 262). */
export const overlayCanvas = (search: string) =>
  new URLSearchParams(search).get("canvas") === "v" ? "v" : "h";

/** The page for `?platforms=twitch,kick&lang=es&canvas=v`, styled with `theme` (the active one). */
export function chatPage(search: string, theme: Theme = neutral): string {
  const params = new URLSearchParams(search);
  const lang = overlayLanguage(search);
  const t = createI18n(lang).t;
  const wanted = (params.get("platforms") ?? "").split(",");
  const config: ChatConfig = {
    platforms: Platform.options.filter((p) => wanted.includes(p)),
    max: 50,
  };
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<title>${t("chat.title")}</title>
<style>
${toCss(theme)}${STYLE}</style>
</head>
<body data-canvas="${overlayCanvas(search)}">
<ol id="chat"></ol>
<script type="application/json" id="config">${scriptJson(config)}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
