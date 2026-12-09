// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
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
const load = (search: string) => {
  const doc = parse(alertsPage(search));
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
  alertsClient({ platforms: [], lang: "en", texts: {}, fallback: {} });
  FakeSocket.all.at(-1)?.frame("changed", { what: "theme" });
  expect(reload).toHaveBeenCalledOnce();
});
