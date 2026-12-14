// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// App navigation (BRIEF §6 v26, #438): the left rail, section routes, and a Panel that stays
// mounted while another section shows.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { App } from "../src/App.tsx";
import { fakeCore } from "./fake-core.ts";
import { fakeThemes } from "./fake-themes.ts";

afterEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/");
});

function setup(url = "/") {
  history.replaceState(null, "", url);
  render(
    <App host={fakeCore([]).host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />,
  );
  return screen.queryByRole("navigation", { name: "Sections" }) as HTMLElement;
}
const items = (rail: HTMLElement) => within(rail).getAllByRole("link");
const panel = () => document.querySelector<HTMLElement>(".hd-panel") as HTMLElement;
const back = () => act(() => dispatchEvent(new PopStateEvent("popstate")));

test("the rail lists the five sections in order, as links, Panel current at /", () => {
  const rail = setup();
  expect(items(rail).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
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

test("the rail collapses to icons, keeps the labels as names and tooltips, and remembers it", () => {
  let rail = setup();
  const toggle = within(rail).getByRole("button", { name: "Collapse navigation" });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(toggle);
  expect(
    within(rail).getByRole("button", { name: "Expand navigation" }).getAttribute("aria-expanded"),
  ).toBe("false");
  expect(within(rail).getByRole("link", { name: "Stream" }).getAttribute("title")).toBe("Stream");
  expect(localStorage.getItem("hypedesk.railCollapsed")).toBe("1");
  document.body.innerHTML = "";
  rail = setup();
  expect(rail.hasAttribute("data-collapsed")).toBe(true);
});

test("dock and phone have no rail yet (#439)", () => {
  setup("/?view=dock");
  expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
});
