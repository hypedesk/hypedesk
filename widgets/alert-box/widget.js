// SPDX-License-Identifier: MIT
// Alert Box: shows the alert queue's current alert (`hypedesk:alert`). Each numbered variation
// (alert1_…, alert2_…) is a set of fields: the first enabled one whose event type, platform and
// amount match is shown. When it ends the widget releases the queue with `HypeDesk.resumeQueue()`;
// the core moves on once every open instance has, or after `widgetDuration`.
// Plain browser JS on purpose: copy it, change it, make it yours.

// Default texts, by page language (`?lang=`). `{one, other}` pick by amount.
const TEXTS = {
  en: {
    anonymous: "Anonymous",
    gift: "a gift",
    reward: "a reward",
    follow: "{user} followed!",
    sub: "{user} subscribed!",
    resub: {
      one: "{user} resubscribed for {amount} month!",
      other: "{user} resubscribed for {amount} months!",
    },
    giftSub: { one: "{user} gifted a sub!", other: "{user} gifted {amount} subs!" },
    giftSubTo: "{user} gifted a sub to {recipient}!",
    cheer: { one: "{user} cheered {amount} bit!", other: "{user} cheered {amount} bits!" },
    raid: {
      one: "{user} is raiding with {amount} viewer!",
      other: "{user} is raiding with {amount} viewers!",
    },
    tiktokGift: {
      one: "{user} sent {giftName} ({amount} diamond)!",
      other: "{user} sent {giftName} ({amount} diamonds)!",
    },
    like: { one: "{amount} like!", other: "{amount} likes!" },
    share: "{user} shared the stream!",
    superChat: "{user} sent a {amount} Super Chat!",
    membership: "{user} became a member!",
    giftMembership: {
      one: "{user} gifted a membership!",
      other: "{user} gifted {amount} memberships!",
    },
    kicksGift: { one: "{user} sent {amount} Kick!", other: "{user} sent {amount} Kicks!" },
    donation: "{user} donated {amount}!",
    redemption: "{user} redeemed {reward}!",
  },
  es: {
    anonymous: "Anónimo",
    gift: "un regalo",
    reward: "una recompensa",
    follow: "¡{user} te sigue!",
    sub: "¡{user} se suscribió!",
    resub: {
      one: "¡{user} renovó su suscripción: {amount} mes!",
      other: "¡{user} renovó su suscripción: {amount} meses!",
    },
    giftSub: {
      one: "¡{user} regaló una suscripción!",
      other: "¡{user} regaló {amount} suscripciones!",
    },
    giftSubTo: "¡{user} le regaló una suscripción a {recipient}!",
    cheer: { one: "¡{user} envió {amount} bit!", other: "¡{user} envió {amount} bits!" },
    raid: {
      one: "¡{user} llega en raid con {amount} espectador!",
      other: "¡{user} llega en raid con {amount} espectadores!",
    },
    tiktokGift: {
      one: "¡{user} envió {giftName} ({amount} diamante)!",
      other: "¡{user} envió {giftName} ({amount} diamantes)!",
    },
    like: { one: "¡{amount} me gusta!", other: "¡{amount} me gusta!" },
    share: "¡{user} compartió el directo!",
    superChat: "¡{user} envió un Super Chat de {amount}!",
    membership: "¡{user} se hizo miembro!",
    giftMembership: {
      one: "¡{user} regaló una membresía!",
      other: "¡{user} regaló {amount} membresías!",
    },
    kicksGift: { one: "¡{user} envió {amount} Kick!", other: "¡{user} envió {amount} Kicks!" },
    donation: "¡{user} donó {amount}!",
    redemption: "¡{user} canjeó {reward}!",
  },
};
const lang = document.documentElement.lang || "en";
const texts = TEXTS[lang.slice(0, 2)] ?? TEXTS.en;

const DEFAULT_SECONDS = 6;
const OUT_MS = 500;
const root = document.getElementById("alert");
const fontStyle = document.getElementById("alert-fonts");

let cfg = {}; // the current fieldData
let current; // { box, timers: [], done }
const fontFamilies = new Map(); // font file URL → its @font-face family name

/** The variation numbers present in fields.json, in order. */
const slots = () =>
  Object.keys(cfg)
    .map((k) => /^alert(\d+)_type$/.exec(k)?.[1])
    .filter(Boolean)
    .map(Number)
    .sort((a, b) => a - b);
const field = (n, name) => cfg[`alert${n}_${name}`];

/** The first enabled variation for this event, or undefined. */
function pick(e) {
  const amount = e.amount ?? 0;
  return slots().find((n) => {
    const max = Number(field(n, "maxAmount")) || Infinity;
    return (
      field(n, "enabled") &&
      field(n, "type") === e.type &&
      (!field(n, "platform") || field(n, "platform") === e.platform) &&
      amount >= (Number(field(n, "minAmount")) || 0) &&
      amount <= max
    );
  });
}

/** Font files become @font-face rules, loaded up front so the first alert already has them. */
function loadFonts() {
  const files = [cfg.fontFile, ...slots().map((n) => field(n, "fontFile"))].filter(Boolean);
  for (const url of files)
    if (!fontFamilies.has(url)) fontFamilies.set(url, `hd-font-${fontFamilies.size + 1}`);
  // JSON.stringify gives a valid, escaped CSS string.
  fontStyle.textContent = [...fontFamilies]
    .map(
      ([url, family]) =>
        `@font-face { font-family: "${family}"; src: url(${JSON.stringify(url)}); }`,
    )
    .join("\n");
}
const family = (name, file) =>
  file ? `"${fontFamilies.get(file)}"` : name ? JSON.stringify(name) : "";

function amountText(e) {
  const n = e.amount ?? 1;
  if (e.currency && (e.type === "donation" || e.type === "superChat")) {
    try {
      return new Intl.NumberFormat(lang, { style: "currency", currency: e.currency }).format(n);
    } catch {
      // Not an ISO 4217 code: the number plus the code as given.
      return `${new Intl.NumberFormat(lang).format(n)} ${e.currency}`;
    }
  }
  return new Intl.NumberFormat(lang).format(n);
}

function tokens(e) {
  const gift = e.giftName ?? texts.gift;
  return {
    user: e.user?.displayName || texts.anonymous,
    amount: amountText(e),
    giftName: gift,
    gift,
    message: e.message ?? "",
    recipient: e.recipient?.displayName ?? "",
    reward: e.reward?.title ?? texts.reward,
    platform: e.platform,
  };
}

function defaultText(e) {
  const key =
    e.type === "resub" && !e.amount
      ? "sub"
      : e.type === "giftSub" && e.recipient
        ? "giftSubTo"
        : e.type;
  const t = texts[key] ?? "";
  return typeof t === "string" ? t : e.amount === undefined || e.amount === 1 ? t.one : t.other;
}

/**
 * A text line with `{placeholders}` filled. Everything goes in as text nodes (user names and
 * messages are untrusted); each filled value gets a `token-<name>` span for styling.
 */
function line(template, values) {
  const div = document.createElement("div");
  div.className = "line";
  for (const part of template.split(/(\{\w+\})/)) {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    if (!name || !(name in values)) {
      if (part) div.append(part);
      continue;
    }
    const span = document.createElement("span");
    span.className = `token-${name}`;
    span.textContent = values[name];
    div.append(span);
  }
  return div.textContent.trim() ? div : null;
}

/** Ends the alert on screen; `release` tells the core this instance is done with it. */
function stop(release) {
  if (!current) return;
  const c = current;
  current = undefined;
  for (const t of c.timers) clearTimeout(t);
  for (const m of c.box.querySelectorAll("video, audio")) m.pause?.();
  c.box.remove();
  if (release) HypeDesk.resumeQueue();
}

function end(c) {
  if (current !== c || c.ending) return;
  c.ending = true;
  c.box.classList.add("out");
  c.timers.push(setTimeout(() => current === c && stop(true), OUT_MS));
}

/** Starts media muted when the browser blocks sound (a normal browser does, OBS does not). */
function play(media) {
  media.play?.()?.catch?.(() => {
    media.muted = true;
    media.play().catch(() => {}); // still blocked: the alert shows without it
  });
}

function show(alert) {
  stop(false);
  const e = alert.event;
  const n = pick(e);
  if (n === undefined) {
    HypeDesk.resumeQueue(); // nothing to show here: don't hold the queue
    return;
  }
  const box = document.createElement("div");
  box.className = "alert";
  box.dataset.variation = String(n);
  box.dataset.type = e.type;
  box.dataset.platform = e.platform;
  box.dataset.in = field(n, "in") || "fade";
  box.dataset.out = field(n, "out") || "fade";
  if (cfg.textShadow) box.classList.add("shadow");
  const c = { box, timers: [] };
  const volume = Math.min(1, Math.max(0, Number(field(n, "volume") ?? 100) / 100));

  const video = field(n, "video");
  const image = field(n, "image");
  if (video) {
    const el = document.createElement("video");
    el.className = "media";
    el.setAttribute("src", video);
    el.playsInline = true;
    el.volume = volume;
    el.addEventListener("ended", () => end(c));
    el.addEventListener("error", () =>
      c.timers.push(setTimeout(() => end(c), DEFAULT_SECONDS * 1000)),
    );
    box.append(el);
    play(el);
  } else if (image) {
    const el = document.createElement("img");
    el.className = "media";
    el.setAttribute("src", image);
    el.setAttribute("alt", "");
    box.append(el);
  }
  const sound = field(n, "sound");
  if (sound) {
    const audio = document.createElement("audio");
    audio.setAttribute("src", sound);
    audio.volume = volume;
    box.append(audio);
    play(audio);
  }

  const values = tokens(e);
  const text = document.createElement("div");
  text.className = "text";
  text.style.top = `${Number(field(n, "textY") ?? 80)}%`;
  text.style.fontSize = `${Number(field(n, "fontSize")) || Number(cfg.fontSize) || 48}px`;
  const font = family(field(n, "font"), field(n, "fontFile")) || family(cfg.font, cfg.fontFile);
  if (font) text.style.fontFamily = `${font}, var(--font-overlay, sans-serif)`;
  for (const template of [field(n, "line1") || defaultText(e), field(n, "line2") ?? ""]) {
    const div = line(template, values);
    if (div) text.append(div);
  }
  box.append(text);
  root.append(box);
  current = c;

  // How long: the variation's duration, else until the video ends, else 6 s; never past
  // widgetDuration, which is how long the core waits for us anyway.
  const seconds = Number(field(n, "duration")) || (video ? 0 : DEFAULT_SECONDS);
  const cap = (Number(cfg.widgetDuration) || 30) * 1000 - OUT_MS;
  c.timers.push(setTimeout(() => end(c), seconds ? Math.min(seconds * 1000, cap) : cap));
}

// The `box` field (a rect in percent of the page) places the widget. The overlay editor draws its
// handles from the same value, so the element uses it as-is.
function place(el, box) {
  if (!box) return;
  el.style.left = `${box.x}%`;
  el.style.top = `${box.y}%`;
  el.style.width = `${box.width}%`;
  el.style.height = `${box.height}%`;
  if (box.anchor) el.dataset.anchor = box.anchor;
}

function apply(fieldData) {
  cfg = fieldData;
  place(root, cfg.box);
  loadFonts();
  root.style.setProperty("--text-color", cfg.textColor);
  root.style.setProperty("--highlight-color", cfg.highlightColor);
  root.style.setProperty("--media-fit", cfg.mediaFit);
}

window.addEventListener("onWidgetLoad", (e) => apply(e.detail.fieldData));
window.addEventListener("onEventReceived", (e) => {
  const { listener, event } = e.detail;
  if (listener === "hypedesk:alert") show(event);
  else if (listener === "event:skip")
    stop(false); // the core already moved on
  else if (listener === "hypedesk:settings") apply(event.fieldData);
});
