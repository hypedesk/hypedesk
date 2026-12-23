// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// App navigation (BRIEF §6 v26, #438): the left rail, section routes, and a Panel that stays
// mounted while another section shows.

import type { StreamEvent } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { App } from "../../src/app/App.tsx";
import { fakeCore } from "../support/fake-core.ts";
import { fakeThemes } from "../support/fake-themes.ts";

afterEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/");
});

let core: ReturnType<typeof fakeCore>;
function setup(url = "/", sources: unknown[] = []) {
  history.replaceState(null, "", url);
  core = fakeCore(sources);
  render(<App host={core.host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />);
  return screen.queryByRole("navigation", { name: "Sections" }) as HTMLElement;
}
const items = (rail: HTMLElement) => within(rail).getAllByRole("link");
const panel = () => document.querySelector<HTMLElement>(".hd-panel") as HTMLElement;
const back = () => act(() => dispatchEvent(new PopStateEvent("popstate")));

test("the rail lists the five sections in order, as links, Panel current at /", () => {
  const rail = setup();
  expect(items(rail).map((a) => [a.getAttribute("aria-label"), a.getAttribute("href")])).toEqual([
    ["Panel", "/"],
    ["Alerts & overlays", "/overlays"],
    ["Stream", "/stream"],
    ["Connections", "/connections"],
    ["Settings", "/settings"],
  ]);
  expect(within(rail).getByRole("link", { name: "Panel" }).getAttribute("aria-current")).toBe(
    "page",
  );
});

test("switching sections keeps the Panel mounted, hidden and inert, and Back returns", () => {
  const rail = setup("/?view=desktop");
  const dashboard = document.querySelector(".hd-dashboard");
  expect(panel().hidden).toBe(false);
  fireEvent.click(within(rail).getByRole("link", { name: "Settings" }));
  expect(location.pathname + location.search).toBe("/settings?view=desktop");
  expect(screen.getByRole("region", { name: "Settings" })).toBeTruthy();
  expect(panel().hidden).toBe(true);
  expect(panel().inert).toBe(true);
  expect(document.querySelector(".hd-dashboard")).toBe(dashboard);
  expect(within(rail).getByRole("link", { name: "Settings" }).getAttribute("aria-current")).toBe(
    "page",
  );
  history.replaceState(null, "", "/?view=desktop");
  back();
  expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
  expect(panel().hidden).toBe(false);
  expect(document.querySelector(".hd-dashboard")).toBe(dashboard);
});

test("leaving Panel ends edit mode and closes the catalog", () => {
  const rail = setup();
  fireEvent.keyDown(window, { key: "a", code: "KeyA" });
  expect(screen.getByRole("searchbox", { name: "Search widgets" })).toBeTruthy();
  fireEvent.click(within(rail).getByRole("link", { name: "Connections" }));
  fireEvent.click(within(rail).getByRole("link", { name: "Panel" }));
  expect(screen.queryByRole("group", { name: "Layout editing" })).toBeNull();
  expect(screen.queryByRole("searchbox", { name: "Search widgets" })).toBeNull();
});

test("Ctrl+1…5 open the sections in rail order and Ctrl+, opens Settings", () => {
  setup();
  const paths = ["/", "/overlays", "/stream", "/connections", "/settings"];
  for (const [i, path] of [...paths.entries()].reverse()) {
    fireEvent.keyDown(window, { key: String(i + 1), code: `Digit${i + 1}`, ctrlKey: true });
    expect(location.pathname).toBe(path);
  }
  fireEvent.keyDown(window, { key: ",", code: "Comma", ctrlKey: true });
  expect(location.pathname).toBe("/settings");
});

test("section shortcuts don't fire while typing", () => {
  setup("/settings");
  const language = screen.getByRole("combobox", { name: "Language" });
  fireEvent.keyDown(language, { key: "1", code: "Digit1", ctrlKey: true });
  expect(location.pathname).toBe("/settings");
});

test.each([
  ["desktop", "ArrowDown", "ArrowUp"],
  ["dock", "ArrowRight", "ArrowLeft"],
  ["mobile", "ArrowRight", "ArrowLeft"],
])(
  "%s: the rail keeps ?view= in its links, one tab stop on the current item, arrows, Home and End move focus (#439)",
  (view, next, prev) => {
    const rail = setup(`/stream?view=${view}`);
    const links = items(rail);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(
      ["/", "/overlays", "/stream", "/connections", "/settings"].map((p) => `${p}?view=${view}`),
    );
    expect(links.map((a) => a.tabIndex)).toEqual([-1, -1, 0, -1, -1]);
    const press = (key: string) =>
      fireEvent.keyDown(document.activeElement as HTMLElement, { key });
    (links[2] as HTMLElement).focus();
    press(next);
    expect(document.activeElement).toBe(links[3]);
    press("End");
    expect(document.activeElement).toBe(links[4]);
    press(next);
    expect(document.activeElement).toBe(links[0]);
    press(prev);
    expect(document.activeElement).toBe(links[4]);
    press("Home");
    expect(document.activeElement).toBe(links[0]);
    // Moving focus does not navigate; a click does.
    expect(location.pathname).toBe("/stream");
    fireEvent.click(links[0] as HTMLElement);
    expect(location.pathname + location.search).toBe(`/?view=${view}`);
    expect(panel().hidden).toBe(false);
  },
);

let n = 0;
const event = (): StreamEvent => ({
  id: `twitch:${++n}`,
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  type: "follow",
  timestamp: 1,
});
const chatMessage = () => ({
  id: `twitch:m${++n}`,
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  user: { id: "1", login: "a", displayName: "A", badges: [], roles: {} },
  text: "hi",
  parts: [{ type: "text", text: "hi" }],
  timestamp: 1,
});
const panelLink = (nav: HTMLElement) => items(nav)[0] as HTMLElement;
const badge = (nav: HTMLElement) => panelLink(nav).querySelector(".hd-rail-badge");

test("Panel badge: counts events (not chat, not replays) while away, clears on return", async () => {
  const rail = setup();
  await core.open();
  core.frame("event", event());
  expect(badge(rail)).toBeNull();
  fireEvent.click(within(rail).getByRole("link", { name: "Stream" }));
  core.frame("message", chatMessage());
  core.frame("event", event(), true);
  expect(badge(rail)).toBeNull();
  core.frame("event", event());
  core.frame("event", event());
  core.frame("event", event());
  expect(badge(rail)?.textContent).toBe("3");
  expect(within(rail).getByRole("link", { name: "Panel, 3 new events" })).toBe(panelLink(rail));
  fireEvent.click(panelLink(rail));
  expect(badge(rail)).toBeNull();
  expect(within(rail).getByRole("link", { name: "Panel" })).toBe(panelLink(rail));
  // Counting starts again from zero on the next visit.
  fireEvent.keyDown(window, { key: "5", code: "Digit5", ctrlKey: true });
  core.frame("event", event());
  expect(badge(rail)?.textContent).toBe("1");
  expect(within(rail).getByRole("link", { name: "Panel, 1 new event" })).toBeTruthy();
});

const source = {
  id: "tiktok:tikfinity",
  platform: "tiktok",
  kind: "tikfinity",
  capabilities: {},
  status: "connected",
};

test("the rail says when Stream is live and when a source is down (#539)", async () => {
  const nav = setup("/", [source]);
  await core.open();
  expect(within(nav).queryByRole("link", { name: "Stream, live" })).toBeNull();
  core.frame("stats", { platform: "tiktok", viewers: 5, updatedAt: 1, startedAt: 1 });
  expect(within(nav).getByRole("link", { name: "Stream, live" })).toBe(items(nav)[2]);
  core.frame("status", { sourceId: source.id, status: "reconnecting" });
  expect(
    within(nav).getByRole("link", { name: "Connections, a source is disconnected" }),
  ).toBeTruthy();
  core.frame("status", { sourceId: source.id, status: "connected" });
  expect(within(nav).getByRole("link", { name: "Connections" })).toBe(items(nav)[3]);
});
