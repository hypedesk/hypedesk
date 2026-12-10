// SPDX-License-Identifier: AGPL-3.0-only
// Alert overlay for OBS Browser Sources (#59), served at `/overlay/alerts`. The core owns the queue
// and its timer; this page shows `current` from the `alerts` frame on /api/ws, so every instance
// (one per canvas) shows the same alert at the same time. With an active asset pack (issue 281), an
// alert that has a template shows its media, sound and text lines; any other is the text card.
import {
  type AssetPack,
  type PackTemplate,
  Platform,
  pickTemplate,
  resolveLayout,
} from "@hypedesk/shared";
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
  canvas: "h" | "v";
  /** The active asset pack: its files are under `base` on the core's origin. */
  pack?: { base: string; fonts: NonNullable<AssetPack["fonts"]>; alerts: PackTemplate[] };
}

/**
 * Browser-side client. It is shipped as `alertsClient.toString()`, so it must stay
 * self-contained: no imports, no outer variables, only browser globals. `pick` and `layout` are
 * shipped the same way and passed in.
 */
export function alertsClient(
  config: AlertsConfig,
  pick: typeof pickTemplate,
  layout: typeof resolveLayout,
): void {
  const root = document.getElementById("alert") as HTMLElement;
  const pack = config.pack;
  /** A pack file on the core's origin, under the pack's folder; null for anything else. */
  const asset = (path?: string) => {
    if (!pack || !path) return null;
    const parts = path.split("/");
    if (parts.some((p) => p === "" || p === "." || p === ".." || p.includes("\\"))) return null;
    try {
      const url = new URL(pack.base + parts.map(encodeURIComponent).join("/"), location.href);
      return url.origin === location.origin && url.pathname.startsWith(pack.base) ? url.href : null;
    } catch {
      return null;
    }
  };
  for (const f of pack?.fonts ?? []) {
    const src = asset(f.file);
    if (src && typeof FontFace !== "undefined")
      new FontFace(f.family, `url("${src}")`)
        .load()
        .then((face) => document.fonts.add(face))
        // Background: a missing font falls back to the theme's overlay font.
        .catch(() => {});
  }
  let outTimer: ReturnType<typeof setTimeout> | undefined;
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
  type Current = { play: number; endsAt: number; alert: { event: Event; canvas?: string } };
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
  const tokens = (e: Event): Record<string, string> => ({
    user: e.user?.displayName ?? config.fallback.user ?? "",
    recipient: e.recipient?.displayName ?? "",
    gift: e.giftName ?? config.fallback.gift ?? "",
    giftName: e.giftName ?? config.fallback.gift ?? "",
    reward: e.reward?.title ?? config.fallback.reward ?? "",
    message: e.message ?? "",
    amount: amount(e),
  });
  const fill = (text: string, values: Record<string, string>) =>
    text.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");
  /** The pack template's media, sound and text lines; user strings only ever become text. */
  const packAlert = (e: Event, tpl: PackTemplate, endsAt: number) => {
    const l = layout(tpl, config.canvas);
    const box = document.createElement("div");
    box.className = "pack";
    box.dataset.type = e.type;
    box.dataset.in = l.in ?? "fade";
    box.dataset.text = l.text ?? "below";
    box.style.left = `${Number(l.x)}%`;
    box.style.top = `${Number(l.y)}%`;
    box.style.width = `${Number(l.width)}%`;
    if (l.font) box.style.fontFamily = `"${l.font}", var(--font-overlay)`;
    const volume = l.volume ?? 1;
    const src = asset(l.media);
    if (src) {
      const video = /\.(webm|mp4)$/i.test(src);
      const el = document.createElement(video ? "video" : "img");
      el.setAttribute("src", src);
      el.setAttribute("alt", "");
      if (el instanceof HTMLVideoElement) {
        el.autoplay = true;
        el.playsInline = true;
        el.volume = volume;
        // A normal browser blocks autoplay with sound (OBS does not): play it muted there.
        el.play?.()?.catch?.(() => {
          el.muted = true;
          el.play().catch(() => {});
        });
      }
      box.append(el);
    }
    const sound = asset(l.sound);
    if (sound) {
      const audio = document.createElement("audio");
      audio.setAttribute("src", sound);
      audio.autoplay = true;
      audio.volume = volume;
      box.append(audio);
    }
    if (l.lines?.length) {
      const values = tokens(e);
      const lines = document.createElement("div");
      lines.className = "lines";
      if (l.text === "over") lines.style.top = `${Number(l.textY ?? 50)}%`;
      for (const line of l.lines) {
        const div = document.createElement("div");
        div.className = "line";
        div.textContent = fill(line.text, values);
        if (line.size) div.style.fontSize = `${Number(line.size)}px`;
        if (line.color) div.style.color = line.color;
        lines.append(div);
      }
      box.append(lines);
    }
    const out = l.out ?? "fade";
    if (out !== "none") {
      box.dataset.out = out;
      outTimer = setTimeout(() => box.classList.add("out"), Math.max(0, endsAt - Date.now() - 400));
    }
    return box;
  };
  const title = (e: Event) => {
    const key =
      e.type === "resub" && !e.amount
        ? "sub"
        : e.type === "giftSub" && e.recipient
          ? "giftSubTo"
          : e.type;
    const [one, other] = config.texts[key] ?? ["", ""];
    return fill(e.amount === 1 || e.amount === undefined ? one : other, tokens(e));
  };
  const render = (state: { current?: Current }) => {
    const cur = state.current;
    const e = cur?.alert.event;
    const visible =
      e &&
      (!config.platforms.length || config.platforms.includes(e.platform)) &&
      (!cur.alert.canvas || cur.alert.canvas === config.canvas);
    if (visible && cur.play === shown) return;
    clearTimeout(outTimer);
    root.replaceChildren();
    shown = visible ? cur.play : undefined;
    if (!visible) return;
    const tpl = pack && pick(pack.alerts, e);
    if (tpl) {
      root.append(packAlert(e, tpl, cur.endsAt));
      return;
    }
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
      else if (type === "changed" && (data.what === "theme" || data.what === "pack"))
        location.reload();
    };
    // The core may restart while OBS keeps the source open.
    ws.onclose = () => setTimeout(connect, 2000);
  };
  connect();
}

const SCRIPT = `(${alertsClient})(JSON.parse(document.getElementById("config").textContent), ${pickTemplate}, ${resolveLayout});`;

/** Pack media and fonts come from the core's own origin (`/assets/`). */
export const ALERTS_CSP = overlayCsp(SCRIPT, true);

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
/* Asset pack alerts (issue 281): placed on the whole canvas by the template's x, y and width. */
.pack {
  position: fixed; translate: -50% -50%; display: flex; flex-direction: column;
  align-items: center; text-align: center; font-family: var(--font-overlay);
}
.pack[data-text="above"] { flex-direction: column-reverse; }
.pack > img, .pack > video { display: block; width: 100%; height: auto; }
.pack .lines { font-weight: 700; line-height: 1.15; overflow-wrap: anywhere; }
.pack[data-text="over"] .lines { position: absolute; left: 0; right: 0; translate: 0 -50%; }
.pack[data-in="fade"] { animation: fade 400ms ease-out both; }
.pack[data-in="slide"] { animation: slide 400ms ease-out both; }
.pack[data-in="zoom"] { animation: zoom 400ms cubic-bezier(0.2, 1.4, 0.4, 1) both; }
.pack.out[data-out="fade"] { animation: fade 400ms ease-in reverse both; }
.pack.out[data-out="slide"] { animation: slide 400ms ease-in reverse both; }
.pack.out[data-out="zoom"] { animation: zoom 400ms ease-in reverse both; }
@keyframes fade { from { opacity: 0; } }
@keyframes slide { from { opacity: 0; transform: translateY(1.5em); } }
@keyframes zoom { from { opacity: 0; transform: scale(0.3); } }
@media (prefers-reduced-motion: reduce) { .card, .pack, .pack.out { animation: none; } }
/* Vertical (9:16) canvas: below TikTok's top bar, clear of its right-hand buttons and of the
   comments and gift bar at the bottom. */
body[data-canvas="v"] #alert { align-items: flex-start; padding: 16vh 18vw 35vh 6vw; }
`;

/**
 * The page for `?platforms=tiktok&lang=es&canvas=v`, styled with `theme` (the active one), with
 * the templates of `active`, the active asset pack.
 */
export function alertsPage(
  search: string,
  theme: Theme = neutral,
  active?: { id: string; pack: AssetPack },
): string {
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
    canvas: overlayCanvas(search),
    ...(active && {
      pack: {
        base: `/assets/${encodeURIComponent(active.id)}/`,
        fonts: active.pack.fonts ?? [],
        alerts: active.pack.alerts,
      },
    }),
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
