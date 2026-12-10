// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom

import { type AssetPack, pickTemplate, resolveLayout } from "@hypedesk/shared";
import { highContrast, neutral, toCss } from "@hypedesk/theme-kit";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ALERTS_CSP, alertsClient, alertsPage } from "../src/alerts.ts";

class FakeSocket {
  static all: FakeSocket[] = [];
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  frame(type: string, data: unknown) {
    this.onmessage?.({ data: JSON.stringify({ type, data }) });
  }
}

const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

const user = (displayName: string, platform = "twitch") => ({
  platform,
  id: displayName,
  login: displayName,
  displayName,
  badges: [],
  roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
});
let play = 0;
const playing = (event: object) => ({
  paused: false,
  queue: [],
  history: [],
  current: {
    alert: { id: "a", event: { id: "e", sourceId: "s", timestamp: 1, ...event } },
    startedAt: 1,
    endsAt: 2,
    play: ++play,
  },
});
const idle = { paused: false, queue: [], history: [] };

/** Loads the page as OBS would: its config block, then its inline script. */
const load = (search: string, pack?: Parameters<typeof alertsPage>[2]) => {
  const doc = parse(alertsPage(search, neutral, pack));
  document.body.innerHTML = doc.body.innerHTML;
  document.body.dataset.canvas = doc.body.dataset.canvas;
  const script = doc.querySelector("script:not([type])")?.textContent ?? "";
  new Function(script)();
  const ws = FakeSocket.all.at(-1);
  if (!ws) throw new Error("no socket");
  return ws;
};
const card = () => document.querySelector("#alert > .card") as HTMLElement | null;

beforeEach(() => {
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
});
afterEach(() => vi.unstubAllGlobals());

test.each(["h", "v"])("renders the current alert as text on the %s canvas", (canvas) => {
  const ws = load(`?canvas=${canvas}`);
  expect(document.body.dataset.canvas).toBe(canvas);
  ws.frame(
    "alerts",
    playing({
      platform: "twitch",
      type: "cheer",
      amount: 1500,
      user: user("<b>Ann</b>"),
      message: "gg",
    }),
  );
  expect(card()?.dataset).toMatchObject({ platform: "twitch", type: "cheer" });
  expect(card()?.querySelector(".title")?.textContent).toBe("<b>Ann</b> cheered 1,500 bits!");
  expect(card()?.querySelector("b")).toBeNull();
  expect(card()?.querySelector(".message")?.textContent).toBe("gg");
  ws.frame("alerts", idle);
  expect(card()).toBeNull();
});

test("one alert at a time; a replay of the same alert plays again", () => {
  const ws = load("");
  const state = playing({ platform: "kick", type: "follow", user: user("Bo", "kick") });
  ws.frame("alerts", state);
  const first = card();
  ws.frame("alerts", { ...state, queue: [{ id: "x" }] });
  expect(card()).toBe(first);
  ws.frame("alerts", playing({ platform: "kick", type: "follow", user: user("Bo", "kick") }));
  expect(card()).not.toBe(first);
  expect(document.querySelectorAll("#alert > .card")).toHaveLength(1);
});

test("platforms= hides alerts of other platforms", () => {
  const ws = load("?platforms=tiktok");
  ws.frame("alerts", playing({ platform: "twitch", type: "follow", user: user("A") }));
  expect(card()).toBeNull();
  ws.frame(
    "alerts",
    playing({
      platform: "tiktok",
      type: "tiktokGift",
      amount: 5,
      giftName: "Rose",
      user: user("T", "tiktok"),
    }),
  );
  expect(card()?.querySelector(".title")?.textContent).toBe("T sent Rose (5 diamonds)!");
});

test("texts: anonymous gifters, plurals, money, milestones and Spanish", () => {
  const ws = load("?lang=es");
  const title = (event: object) => {
    ws.frame("alerts", playing(event));
    return card()?.querySelector(".title")?.textContent;
  };
  expect(title({ platform: "twitch", type: "giftSub", amount: 20 })).toBe(
    "¡Anónimo regaló 20 suscripciones!",
  );
  expect(
    title({
      platform: "twitch",
      type: "giftSub",
      amount: 1,
      user: user("A"),
      recipient: user("B"),
    }),
  ).toBe("¡A le regaló una suscripción a B!");
  expect(title({ platform: "tiktok", type: "like", amount: 3000 })).toBe("¡3000 me gusta!");
  expect(
    title({ platform: "youtube", type: "superChat", amount: 5, currency: "USD", user: user("Y") }),
  ).toMatch(/^¡Y envió un Super Chat de 5,00\sUS\$!$/);
});

test("the page: theme tokens, transparent background, config, strict CSP, reload on theme change", () => {
  const html = alertsPage("?platforms=kick,bogus&lang=es");
  expect(html).toContain('<html lang="es">');
  expect(html).toContain(toCss(neutral));
  expect(alertsPage("", highContrast)).toContain(toCss(highContrast));
  expect(html).toContain("background: var(--color-overlay-bg)");
  const doc = parse(html);
  expect(doc.querySelector("script[src]")).toBeNull();
  expect(JSON.parse(doc.getElementById("config")?.textContent ?? "").platforms).toEqual(["kick"]);
  expect(ALERTS_CSP).toContain("default-src 'none'");
  const reload = vi.fn();
  vi.stubGlobal("location", { ...location, reload });
  alertsClient(
    { platforms: [], lang: "en", canvas: "h", texts: {}, fallback: {} },
    pickTemplate,
    resolveLayout,
  );
  FakeSocket.all.at(-1)?.frame("changed", { what: "theme" });
  expect(reload).toHaveBeenCalledOnce();
});

// Asset packs (#281).
const pack = (alerts: AssetPack["alerts"], fonts: AssetPack["fonts"] = []) => ({
  id: "My Pack",
  pack: { name: "My Pack", fonts, alerts },
});
const gift = (amount: number, extra: object = {}) =>
  playing({
    platform: "tiktok",
    type: "tiktokGift",
    amount,
    giftName: "Rose",
    user: user("<img src=x onerror=alert(1)>", "tiktok"),
    ...extra,
  });
const media = () => document.querySelector("#alert > .pack") as HTMLElement | null;

test("renders the pack template: media, sound and text lines with placeholders", () => {
  const ws = load(
    "",
    pack([
      {
        type: "tiktokGift",
        media: "alerts/gift.webm",
        sound: "s/ding.ogg",
        volume: 0.5,
        font: "Pack Sans",
        lines: [{ text: "{user}", size: 50, color: "#ff0000" }, { text: "{amount} × {giftName}" }],
      },
    ]),
  );
  ws.frame("alerts", gift(5));
  const box = media();
  expect(card()).toBeNull();
  const video = box?.querySelector("video");
  expect(video?.getAttribute("src")).toBe(`${location.origin}/assets/My%20Pack/alerts/gift.webm`);
  expect(video?.volume).toBe(0.5);
  expect(box?.querySelector("audio")?.getAttribute("src")).toBe(
    `${location.origin}/assets/My%20Pack/s/ding.ogg`,
  );
  const lines = [...(box?.querySelectorAll(".line") ?? [])] as HTMLElement[];
  // User strings stay text.
  expect(lines.map((l) => l.textContent)).toEqual(["<img src=x onerror=alert(1)>", "5 × Rose"]);
  expect(box?.querySelector("img")).toBeNull();
  expect(lines[0]?.style.fontSize).toBe("50px");
  expect(box?.style.fontFamily).toContain("Pack Sans");
});

test("picks the amount tier and the canvas layout", () => {
  const tiers = pack([
    { type: "tiktokGift", maxAmount: 99, media: "small.png" },
    {
      type: "tiktokGift",
      minAmount: 100,
      media: "big.png",
      horizontal: { width: 20 },
      vertical: { media: "big-v.png", width: 50 },
    },
  ]);
  let ws = load("", tiers);
  ws.frame("alerts", gift(5));
  expect(media()?.querySelector("img")?.getAttribute("src")).toMatch(/\/small\.png$/);
  ws.frame("alerts", gift(500));
  expect(media()?.querySelector("img")?.getAttribute("src")).toMatch(/\/big\.png$/);
  expect(media()?.style.width).toBe("20%");
  ws = load("?canvas=v", tiers);
  ws.frame("alerts", gift(500));
  expect(media()?.querySelector("img")?.getAttribute("src")).toMatch(/\/big-v\.png$/);
  expect(media()?.style.width).toBe("50%");
});

test("no template for the alert: the text alert", () => {
  const ws = load("", pack([{ type: "follow", media: "f.png" }]));
  ws.frame("alerts", gift(5));
  expect(media()).toBeNull();
  expect(card()?.querySelector(".title")?.textContent).toContain("sent Rose");
});

test("a test alert for one canvas shows only on that canvas", () => {
  const v = playing({ platform: "twitch", type: "follow", user: user("A") });
  (v.current.alert as { canvas?: string }).canvas = "v";
  load("?canvas=h").frame("alerts", v);
  expect(card()).toBeNull();
  load("?canvas=v").frame("alerts", v);
  expect(card()).not.toBeNull();
});

test("media only from the core's /assets/ origin", () => {
  const ws = load(
    "",
    pack([
      { type: "tiktokGift", maxAmount: 1, media: "https://evil.test/a.png" },
      { type: "tiktokGift", minAmount: 2, maxAmount: 2, media: "//evil.test/a.png" },
      { type: "tiktokGift", minAmount: 3, media: "../../api/secrets.png" },
    ]),
  );
  for (const n of [1, 2, 3]) {
    ws.frame("alerts", gift(n));
    for (const el of media()?.querySelectorAll("img, video, audio") ?? []) {
      const src = new URL(el.getAttribute("src") ?? "", location.href);
      expect(src.origin).toBe(location.origin);
      expect(src.pathname.startsWith("/assets/My%20Pack/")).toBe(true);
    }
  }
});

test("the page allows media and fonts from its own origin, reloads on a pack change", () => {
  expect(ALERTS_CSP).toContain("media-src 'self'");
  expect(ALERTS_CSP).toMatch(/img-src 'self'/);
  expect(ALERTS_CSP).toMatch(/font-src 'self'/);
  const reload = vi.fn();
  vi.stubGlobal("location", { ...location, reload });
  load("");
  FakeSocket.all.at(-1)?.frame("changed", { what: "pack" });
  expect(reload).toHaveBeenCalledOnce();
});
