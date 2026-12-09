// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { highContrast, neutral, toCss } from "@hypedesk/theme-kit";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CHAT_CSP, chatClient, chatPage } from "../src/chat.ts";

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

const msg = (id: string, platform = "twitch", userId = "u1", over: object = {}) => ({
  id: `${platform}:${id}`,
  platform,
  sourceId: `${platform}:streamerbot`,
  user: { platform, id: userId, login: userId, displayName: `User ${userId}`, badges: [] },
  text: "hi",
  fragments: [{ type: "text", text: "hi" }],
  timestamp: 1,
  ...over,
});

// Parse with the DOM, not a regex (CodeQL js/bad-tag-filter).
const parse = (html: string) => new DOMParser().parseFromString(html, "text/html");

const items = () => [...document.querySelectorAll("#chat > li")] as HTMLElement[];

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  document.body.innerHTML = '<ol id="chat"></ol>';
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const start = (platforms: string[] = [], max = 50) => {
  chatClient({ platforms, max });
  const ws = FakeSocket.all.at(-1);
  if (!ws) throw new Error("no socket");
  return ws;
};

test("connects to the core's /api/ws on the same origin", () => {
  expect(start().url).toBe(`ws://${location.host}/api/ws`);
});

test("renders name and fragments as text, emotes as images", () => {
  start().frame(
    "message",
    msg("1", "twitch", "u1", {
      text: "<b>x</b> Kappa @bob",
      fragments: [
        { type: "text", text: "<b>x</b> " },
        { type: "emote", name: "Kappa", imageUrl: "https://cdn.example/k.png", provider: "native" },
        { type: "mention", login: "bob" },
      ],
    }),
  );
  const [li] = items();
  expect(li?.querySelector("b")).toBeNull();
  expect(li?.textContent).toBe("User u1<b>x</b> @bob");
  const imgs = li?.querySelectorAll("img") ?? [];
  expect(imgs).toHaveLength(1);
  expect(imgs[0]?.getAttribute("alt")).toBe("Kappa");
  expect(li?.dataset.platform).toBe("twitch");
});

test.each([
  "http://cdn.example/k.png",
  "javascript:alert(1)",
  "data:image/png;base64,AAAA",
  "//cdn.example/k.png",
  "/k.png",
  "not a url",
])("renders an emote with a non-https URL (%s) as its name", (imageUrl) => {
  start().frame(
    "message",
    msg("1", "twitch", "u1", { fragments: [{ type: "emote", name: "Kappa", imageUrl }] }),
  );
  const [li] = items();
  expect(li?.querySelector("img")).toBeNull();
  expect(li?.textContent).toBe("User u1Kappa");
});

test("CSP allows images and fonts only over https", () => {
  expect(CHAT_CSP).toContain("img-src https:;");
  expect(CHAT_CSP).not.toContain("http:");
});

test("falls back to the plain text when there are no fragments", () => {
  start().frame("message", msg("1", "kick", "u1", { text: "plain", fragments: [] }));
  expect(items()[0]?.textContent).toBe("User u1plain");
});

test("filters by platform and ignores non-message frames", () => {
  const ws = start(["kick"]);
  ws.frame("message", msg("1", "twitch"));
  ws.frame("message", msg("2", "kick"));
  ws.frame("event", { id: "e" });
  ws.frame("status", { sourceId: "x", status: "connected" });
  expect(items().map((li) => li.dataset.id)).toEqual(["kick:2"]);
});

test("removes a deleted message, and every message of a removed user on that platform", () => {
  const ws = start();
  ws.frame("message", msg("1", "twitch", "a"));
  ws.frame("message", msg("2", "twitch", "b"));
  ws.frame("message", msg("3", "twitch", "a"));
  ws.frame("message", msg("4", "kick", "a"));
  ws.frame("message", msg("5", "twitch", "b"));
  ws.frame("delete", { deletion: { scope: "message", messageId: "twitch:2", platform: "twitch" } });
  ws.frame("delete", { deletion: { scope: "user", userId: "a", platform: "twitch" } });
  expect(items().map((li) => li.dataset.id)).toEqual(["kick:4", "twitch:5"]);
});

test("a session replay after a reconnect adds no duplicates and applies deletions (#153)", () => {
  const ws = start();
  ws.frame("message", msg("1"));
  ws.frame("message", msg("2"));
  // Replay: 1 was deleted while away, 3 is new, 4 arrives already deleted.
  ws.frame("message", { ...msg("1"), deleted: true });
  ws.frame("message", msg("2"));
  ws.frame("message", msg("3"));
  ws.frame("message", { ...msg("4"), deleted: true });
  expect(items().map((li) => li.dataset.id)).toEqual(["twitch:2", "twitch:3"]);
});

test("keeps only the latest messages", () => {
  const ws = start([], 3);
  for (let i = 1; i <= 5; i++) ws.frame("message", msg(String(i)));
  expect(items().map((li) => li.dataset.id)).toEqual(["twitch:3", "twitch:4", "twitch:5"]);
});

test("reconnects when the core goes away", () => {
  start().onclose?.();
  expect(FakeSocket.all).toHaveLength(1);
  vi.advanceTimersByTime(5000);
  expect(FakeSocket.all).toHaveLength(2);
});

test("the page is self-contained: theme tokens, transparent background, config, inline client", () => {
  const html = chatPage("?platforms=kick,bogus,twitch&lang=es");
  expect(html).toContain('<html lang="es">');
  expect(html).toContain("--color-overlay-bg: #00000000");
  expect(html).toContain("background: var(--color-overlay-bg)");
  const doc = parse(html);
  expect(doc.querySelector("script[src]")).toBeNull();
  const config = doc.getElementById("config")?.textContent;
  expect(JSON.parse(config ?? "")).toEqual({ platforms: ["twitch", "kick"], max: 50 });
  expect(chatPage("").includes('<html lang="en">')).toBe(true);
});

test("uses the theme it is given, Neutral by default (#262)", () => {
  expect(chatPage("")).toContain(toCss(neutral));
  const html = chatPage("", highContrast);
  expect(html).toContain(toCss(highContrast));
  expect(html).not.toContain(toCss(neutral));
});

test("canvas=v marks the page for the vertical canvas; anything else is the main one (#262)", () => {
  const canvas = (search: string) => parse(chatPage(search)).body.dataset.canvas;
  expect(canvas("?canvas=v")).toBe("v");
  expect(canvas("?canvas=h")).toBe("h");
  expect(canvas("?canvas=bogus")).toBe("h");
  expect(canvas("")).toBe("h");
});

test("reloads when the active theme changes, so OBS follows it (#262)", () => {
  const reload = vi.fn();
  vi.stubGlobal("location", { ...location, reload });
  const ws = start();
  ws.frame("changed", { what: "layouts", id: "main" });
  expect(reload).not.toHaveBeenCalled();
  ws.frame("changed", { what: "theme" });
  expect(reload).toHaveBeenCalledOnce();
});

test("the inline script runs in a browser and its hash is in the CSP", async () => {
  const html = chatPage("?platforms=kick");
  const doc = parse(html);
  const script = doc.querySelector("script:not([type])")?.textContent ?? "";
  expect(script).not.toBe("");
  const { createHash } = await import("node:crypto");
  const hash = createHash("sha256").update(script).digest("base64");
  expect(CHAT_CSP).toContain(`'sha256-${hash}'`);
  const config = doc.getElementById("config");
  if (!config) throw new Error("no config");
  document.body.innerHTML = '<ol id="chat"></ol>';
  document.body.append(document.importNode(config, true));
  new Function(script)();
  FakeSocket.all[0]?.frame("message", msg("1", "twitch"));
  FakeSocket.all[0]?.frame("message", msg("2", "kick"));
  expect(items().map((li) => li.dataset.id)).toEqual(["kick:2"]);
});
