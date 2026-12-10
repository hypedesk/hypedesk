// SPDX-License-Identifier: AGPL-3.0-only
// Alert overlay for OBS Browser Sources (#59), served at `/overlay/alerts`. The core owns the queue
// and its timer; this page shows `current` from the `alerts` frame on /api/ws, so every instance
// (one per canvas) shows the same alert at the same time. Text only: media per type is issue 281.
import { Platform } from "@hypedesk/shared";
import { neutral, type Theme, toCss } from "@hypedesk/theme-kit";
import { overlayCanvas, overlayCsp, scriptJson } from "./chat.ts";
import { createI18n, overlayLanguage } from "./i18n.ts";

/** Text keys: the event types, plus a single gift sub to a named recipient. */
const KEYS = [
  "follow",
  "sub",
  "resub",
  "giftSub",
  "giftSubTo",
  "cheer",
  "raid",
  "tiktokGift",
  "like",
  "share",
  "superChat",
  "membership",
  "giftMembership",
  "kicksGift",
  "donation",
  "redemption",
] as const;

export interface AlertsConfig {
  /** Platforms to show; empty shows all. */
  platforms: string[];
  lang: string;
  /** Per key: [text for an amount of 1, text for any other amount], with `{user}`-style tokens. */
  texts: Record<string, [string, string]>;
  /** Names for a missing user, gift or reward. */
  fallback: Record<string, string>;
}

/**
 * Browser-side client. It is shipped as `alertsClient.toString()`, so it must stay
 * self-contained: no imports, no outer variables, only browser globals.
 */
export function alertsClient(config: AlertsConfig): void {
  const root = document.getElementById("alert") as HTMLElement;
  type Event = {
    platform: string;
    type: string;
    amount?: number;
    currency?: string;
    message?: string;
    giftName?: string;
    user?: { displayName: string };
    recipient?: { displayName: string };
    reward?: { title: string };
  };
  let shown: number | undefined;
  const amount = (e: Event) => {
    const n = e.amount ?? 1;
    if (e.currency && (e.type === "superChat" || e.type === "donation")) {
      try {
        return new Intl.NumberFormat(config.lang, {
          style: "currency",
          currency: e.currency,
        }).format(n);
      } catch {
        // Not an ISO 4217 code: number plus the code as given.
        return `${new Intl.NumberFormat(config.lang).format(n)} ${e.currency}`;
      }
    }
    return new Intl.NumberFormat(config.lang).format(n);
  };
  const title = (e: Event) => {
    const key =
      e.type === "resub" && !e.amount
        ? "sub"
        : e.type === "giftSub" && e.recipient
          ? "giftSubTo"
          : e.type;
    const [one, other] = config.texts[key] ?? ["", ""];
    const tokens: Record<string, string> = {
      user: e.user?.displayName ?? config.fallback.user ?? "",
      recipient: e.recipient?.displayName ?? "",
      gift: e.giftName ?? config.fallback.gift ?? "",
      reward: e.reward?.title ?? config.fallback.reward ?? "",
      amount: amount(e),
    };
    return (e.amount === 1 || e.amount === undefined ? one : other).replace(
      /\{(\w+)\}/g,
      (_, k: string) => tokens[k] ?? "",
    );
  };
  const render = (state: { current?: { play: number; alert: { event: Event } } }) => {
    const cur = state.current;
    const e = cur?.alert.event;
    const visible = e && (!config.platforms.length || config.platforms.includes(e.platform));
    if (visible && cur.play === shown) return;
    root.replaceChildren();
    shown = visible ? cur.play : undefined;
    if (!visible) return;
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.platform = e.platform;
    card.dataset.type = e.type;
    const head = document.createElement("div");
    head.className = "title";
    head.textContent = title(e);
    card.append(head);
    if (e.message) {
      const msg = document.createElement("div");
      msg.className = "message";
      msg.textContent = e.message;
      card.append(msg);
    }
    root.append(card);
  };
  const connect = () => {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${scheme}://${location.host}/api/ws`);
    ws.onmessage = (e) => {
      const { type, data } = JSON.parse(String(e.data));
      if (type === "alerts") render(data);
      // The page carries the theme's CSS, so a new active theme takes a reload (issue 262).
      else if (type === "changed" && data.what === "theme") location.reload();
    };
    // The core may restart while OBS keeps the source open.
    ws.onclose = () => setTimeout(connect, 2000);
  };
  connect();
}

const SCRIPT = `(${alertsClient})(JSON.parse(document.getElementById("config").textContent));`;

export const ALERTS_CSP = overlayCsp(SCRIPT);

const STYLE = `
html, body { margin: 0; background: var(--color-overlay-bg); }
#alert {
  box-sizing: border-box; height: 100vh; padding: 16px;
  display: flex; align-items: center; justify-content: center;
  font-family: var(--font-overlay); font-size: calc(var(--text-overlay) * 1.6); line-height: 1.3;
  color: var(--color-overlay-text); text-align: center;
}
.card {
  max-width: 100%; padding: 0.6em 1em; overflow-wrap: anywhere;
  background: var(--color-overlay-message-bg); border-radius: var(--radius-overlay);
  border-bottom: 4px solid var(--color-accent);
  animation: in 300ms ease-out;
}
${Platform.options.map((p) => `.card[data-platform="${p}"] { border-bottom-color: var(--color-platform-${p}, var(--color-accent)); }`).join("\n")}
.title { font-weight: 700; }
.message { margin-top: 0.3em; font-size: 0.75em; }
@keyframes in { from { opacity: 0; transform: translateY(0.5em); } }
@media (prefers-reduced-motion: reduce) { .card { animation: none; } }
/* Vertical (9:16) canvas: below TikTok's top bar, clear of its right-hand buttons and of the
   comments and gift bar at the bottom. */
body[data-canvas="v"] #alert { align-items: flex-start; padding: 16vh 18vw 35vh 6vw; }
`;

/** The page for `?platforms=tiktok&lang=es&canvas=v`, styled with `theme` (the active one). */
export function alertsPage(search: string, theme: Theme = neutral): string {
  const params = new URLSearchParams(search);
  const lang = overlayLanguage(search);
  const { t } = createI18n(lang);
  const wanted = (params.get("platforms") ?? "").split(",");
  const tokens = Object.fromEntries(
    ["user", "recipient", "gift", "reward", "amount"].map((k) => [k, `{${k}}`]),
  );
  const config: AlertsConfig = {
    platforms: Platform.options.filter((p) => wanted.includes(p)),
    lang,
    texts: Object.fromEntries(
      KEYS.map((k) => [
        k,
        [
          t(`alerts.events.${k}`, { ...tokens, count: 1 }),
          t(`alerts.events.${k}`, { ...tokens, count: 2 }),
        ],
      ]),
    ),
    fallback: { user: t("alerts.anonymous"), gift: t("alerts.aGift"), reward: t("alerts.aReward") },
  };
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<title>${t("alerts.title")}</title>
<style>
${toCss(theme)}${STYLE}</style>
</head>
<body data-canvas="${overlayCanvas(search)}">
<div id="alert" aria-live="polite"></div>
<script type="application/json" id="config">${scriptJson(config)}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
