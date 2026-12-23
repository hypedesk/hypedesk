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
  // Settings is pinned apart, at the bottom.
  expect(
    within(rail).getByRole("link", { name: "Settings" }).closest(".hd-rail-bottom"),
  ).toBeTruthy();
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

test("an unknown path opens Panel and is replaced by /", () => {
  setup("/nowhere?view=desktop&x=1");
  expect(location.pathname + location.search).toBe("/?view=desktop");
  expect(panel().hidden).toBe(false);
});

test("top bar: viewers on every section; layout switcher and Edit only on Panel; no gear", () => {
  const rail = setup();
  const top = screen.getByRole("banner");
  expect(within(top).getByRole("button", { name: "Edit layout" })).toBeTruthy();
  expect(within(top).queryByRole("button", { name: "Settings" })).toBeNull();
  fireEvent.click(within(rail).getByRole("link", { name: "Stream" }));
  expect(within(top).queryByRole("button", { name: "Edit layout" })).toBeNull();
  expect(within(top).getByTitle("Total viewers")).toBeTruthy();
  expect(screen.getByRole("contentinfo")).toBeTruthy();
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

test("section shortcuts don't fire while typing, and are listed in the help", () => {
  setup("/settings");
  const language = screen.getByRole("combobox", { name: "Language" });
  fireEvent.keyDown(language, { key: "1", code: "Digit1", ctrlKey: true });
  expect(location.pathname).toBe("/settings");
  fireEvent.keyDown(window, { key: "?", code: "Slash", shiftKey: true });
  const help = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
  expect(help.textContent).toContain("Open a section (rail order)");
  expect([...help.querySelectorAll("kbd")].map((k) => k.textContent)).toContain("Ctrl+1…5");
});

test("rail keys: one tab stop on the current item, arrows, Home and End move focus", () => {
  const rail = setup("/stream");
  const links = items(rail);
  expect(links.map((a) => a.tabIndex)).toEqual([-1, -1, 0, -1, -1]);
  const stream = links[2] as HTMLElement;
  stream.focus();
  fireEvent.keyDown(stream, { key: "ArrowDown" });
  expect(document.activeElement).toBe(links[3]);
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "End" });
  expect(document.activeElement).toBe(links[4]);
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
  expect(document.activeElement).toBe(links[0]);
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowUp" });
  expect(document.activeElement).toBe(links[4]);
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Home" });
  expect(document.activeElement).toBe(links[0]);
  // Moving focus does not navigate; Enter (a link click) does.
  expect(location.pathname).toBe("/stream");
});

test("the rail is fixed: short labels, full names, a tooltip with the shortcut, no toggle (#539)", () => {
  localStorage.setItem("hypedesk.railCollapsed", "1");
  const rail = setup();
  expect(within(rail).queryByRole("button")).toBeNull();
  expect(localStorage.getItem("hypedesk.railCollapsed")).toBeNull();
  const overlays = within(rail).getByRole("link", { name: "Alerts & overlays" });
  expect(overlays.querySelector(".hd-rail-label")?.textContent).toBe("Overlays");
  expect(overlays.getAttribute("aria-keyshortcuts")).toBe("Control+2");
  const tip = overlays.parentElement?.querySelector(".hd-rail-tip");
  expect(tip?.textContent).toBe("Alerts & overlaysCtrl+2");
  // The link's name and aria-keyshortcuts already say it.
  expect(tip?.getAttribute("aria-hidden")).toBe("true");
});

test.each(["dock", "mobile"])(
  "%s: the rail is a bottom bar below the status bar, same items, Left/Right move (#439)",
  (view) => {
    const bar = setup(`/stream?view=${view}`);
    expect(bar.classList.contains("hd-bottombar")).toBe(true);
    expect(items(bar).map((a) => a.getAttribute("href"))).toEqual([
      `/?view=${view}`,
      `/overlays?view=${view}`,
      `/stream?view=${view}`,
      `/connections?view=${view}`,
      `/settings?view=${view}`,
    ]);
    expect(within(bar).queryByRole("button")).toBeNull();
    // Below the status bar, at the bottom of the window.
    const status = screen.getByRole("contentinfo");
    expect(status.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The gear and the sheet's Close are gone: the bar reaches every section.
    expect(
      within(screen.getByRole("banner")).queryByRole("button", { name: "Settings" }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    const links = items(bar);
    expect(links.map((a) => a.tabIndex)).toEqual([-1, -1, 0, -1, -1]);
    (links[2] as HTMLElement).focus();
    fireEvent.keyDown(links[2] as HTMLElement, { key: "ArrowRight" });
    expect(document.activeElement).toBe(links[3]);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowLeft" });
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(links[1]);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "End" });
    expect(document.activeElement).toBe(links[4]);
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

test("Panel badge: counts events (not chat, not replays) while away, 99+, clears on return", async () => {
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
  expect(badge(rail)?.getAttribute("aria-hidden")).toBe("true");
  expect(within(rail).getByRole("link", { name: "Panel, 3 new events" })).toBe(panelLink(rail));
  // Not announced live: no live region around it.
  expect(panelLink(rail).closest("[aria-live], [role=status], [role=log]")).toBeNull();
  for (let i = 0; i < 97; i++) core.frame("event", event());
  expect(badge(rail)?.textContent).toBe("99+");
  expect(panelLink(rail).getAttribute("aria-label")).toBe("Panel, 100 new events");
  fireEvent.click(panelLink(rail));
  expect(badge(rail)).toBeNull();
  expect(within(rail).getByRole("link", { name: "Panel" })).toBe(panelLink(rail));
  // Counting starts again from zero on the next visit.
  fireEvent.keyDown(window, { key: "5", code: "Digit5", ctrlKey: true });
  core.frame("event", event());
  expect(badge(rail)?.textContent).toBe("1");
  expect(within(rail).getByRole("link", { name: "Panel, 1 new event" })).toBeTruthy();
});

test("dock: the bottom bar shows the Panel badge too", async () => {
  const bar = setup("/settings?view=dock");
  await core.open();
  core.frame("event", event());
  expect(badge(bar)?.textContent).toBe("1");
});

const source = {
  id: "tiktok:tikfinity",
  platform: "tiktok",
  kind: "tikfinity",
  capabilities: {},
  status: "connected",
};
const dot = (nav: HTMLElement, i: number) => items(nav)[i]?.querySelector(".hd-dot");
const alert = (nav: HTMLElement) => items(nav)[3]?.querySelector(".hd-rail-badge");

test.each(["/", "/?view=dock"])(
  "status at %s: a dot on Stream while live, a ! on Connections while a source is down (#539)",
  async (url) => {
    const nav = setup(url, [source]);
    await core.open();
    expect(dot(nav, 2)).toBeNull();
    expect(alert(nav)).toBeNull();

    core.frame("stats", { platform: "tiktok", viewers: 5, updatedAt: 1, startedAt: 1 });
    expect(dot(nav, 2)?.classList.contains("hd-dot-live")).toBe(true);
    expect(within(nav).getByRole("link", { name: "Stream, live" })).toBe(items(nav)[2]);

    core.frame("status", { sourceId: source.id, status: "reconnecting" });
    expect(alert(nav)?.getAttribute("data-status")).toBe("reconnecting");
    const link = within(nav).getByRole("link", { name: "Connections, a source is disconnected" });
    expect(link.closest("[aria-live], [role=status], [role=log]")).toBeNull();
    core.frame("status", { sourceId: source.id, status: "error" });
    expect(alert(nav)?.getAttribute("data-status")).toBe("error");
    core.frame("status", { sourceId: source.id, status: "connected" });
    expect(alert(nav)).toBeNull();
  },
);
