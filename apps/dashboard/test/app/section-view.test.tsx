// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Sections (BRIEF §6 v26, #438) in the Settings layout (#343, #350): a grouped menu of links, one
// page per URL, drill-down in the dock and on a phone.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { App } from "../../src/app/App.tsx";
import type { Layout } from "../../src/features/panel/layouts/layout.ts";
import { createLayoutStore } from "../../src/features/panel/layouts/store.ts";
import { fakeCore } from "../support/fake-core.ts";
import { fakeThemes } from "../support/fake-themes.ts";

afterEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/");
});

function renderAt(url: string) {
  history.replaceState(null, "", url);
  render(
    <App host={fakeCore([]).host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />,
  );
  return screen.getByRole("region", { name: "Settings" });
}
const menu = () => screen.getByRole("navigation", { name: "Settings" });

test("a grouped menu of links, one page at a time with one h1, starting on Language", () => {
  const view = renderAt("/settings");
  const groups = within(menu())
    .getAllByRole("list")
    .map((l) => document.getElementById(l.getAttribute("aria-labelledby") ?? "")?.textContent);
  expect(groups).toEqual(["General", "Appearance", "Advanced"]);
  // Settings is app-only (#442): every page, in order, per group.
  const pages = within(menu())
    .getAllByRole("list")
    .map((l) =>
      within(l)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    );
  expect(pages).toEqual([
    ["/settings/language", "/settings/viewers", "/settings/setup"],
    ["/settings/theme"],
    ["/settings/shortcuts", "/settings/recordSession", "/settings/server", "/settings/about"],
  ]);
  const heading = within(view).getByRole("heading", { level: 1 });
  expect(heading.textContent).toBe("Language");
  expect(document.activeElement).toBe(heading);
  expect(within(view).getAllByRole("heading", { level: 1 })).toHaveLength(1);
  const language = within(menu()).getByRole("link", { name: "Language" });
  expect(language.getAttribute("aria-current")).toBe("page");
  expect(language.getAttribute("href")).toBe("/settings/language");
  expect(screen.getByRole("combobox", { name: "Language" })).toBeTruthy();
});

test("choosing an entry changes the URL, shows its page, marks it and focuses its heading", () => {
  const view = renderAt("/settings");
  fireEvent.click(within(menu()).getByRole("link", { name: "Server" }));
  expect(location.pathname).toBe("/settings/server");
  const heading = within(view).getByRole("heading", { level: 1 });
  expect(heading.textContent).toBe("Server");
  expect(document.activeElement).toBe(heading);
  expect(within(menu()).getByRole("link", { name: "Server" }).getAttribute("aria-current")).toBe(
    "page",
  );
  expect(within(menu()).getByRole("link", { name: "Language" }).hasAttribute("aria-current")).toBe(
    false,
  );
  expect(screen.getByRole("button", { name: "Shut down server" })).toBeTruthy();
});

test("a deep link opens its page; an unknown page is replaced by the section", () => {
  let view = renderAt("/settings/recordSession");
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe(
    "Record session (debug)",
  );
  document.body.innerHTML = "";
  view = renderAt("/settings/nope?view=desktop");
  expect(location.pathname + location.search).toBe("/settings?view=desktop");
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Language");
});

test("a remembered page from before the rail is dropped, and the page is not remembered", () => {
  localStorage.setItem("hypedesk.settingsPage", "obs");
  const view = renderAt("/settings");
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Language");
  expect(localStorage.getItem("hypedesk.settingsPage")).toBeNull();
  fireEvent.click(within(menu()).getByRole("link", { name: "Theme" }));
  expect(localStorage.getItem("hypedesk.settingsPage")).toBeNull();
});

// The full table of BRIEF §6 v26 (#442): every page id of the old Settings, through the app's sections.
test.each([
  ["language", "/settings/language"],
  ["viewers", "/settings/viewers"],
  ["setup", "/settings/setup"],
  ["sources", "/connections/sources"],
  ["bridgePack", "/connections/bridge-pack"],
  ["obs", "/connections/obs"],
  ["browserSources", "/connections/obs"],
  ["overlayWidgets", "/overlays/widgets"],
  ["alerts", "/overlays/alerts"],
  ["streamInfo", "/stream/info"],
  ["theme", "/settings/theme"],
  ["recordSession", "/settings/recordSession"],
  ["shortcuts", "/settings/shortcuts"],
  ["server", "/settings/server"],
])("the old Settings page %s opens at %s", (id, path) => {
  history.replaceState(null, "", `/settings/${id}?view=desktop`);
  const length = history.length;
  render(
    <App host={fakeCore([]).host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />,
  );
  expect(location.pathname + location.search).toBe(`${path}?view=desktop`);
  // A redirect replaces the old URL: Back does not return to it.
  expect(history.length).toBe(length);
});

test("Escape does not leave a section", () => {
  renderAt("/settings");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.getByRole("region", { name: "Settings" })).toBeTruthy();
  expect(location.pathname).toBe("/settings");
});

test("Keyboard shortcuts page opens the shortcut help", () => {
  renderAt("/settings/shortcuts");
  fireEvent.click(screen.getByRole("button", { name: "Show keyboard shortcuts" }));
  expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
});

test("dock: the menu drills down to a page and back, through the URL", () => {
  const view = renderAt("/settings?view=dock");
  expect(within(view).queryByRole("heading", { level: 1 })).toBeNull();
  fireEvent.click(within(menu()).getByRole("link", { name: "Theme" }));
  expect(location.pathname + location.search).toBe("/settings/theme?view=dock");
  expect(screen.queryByRole("navigation", { name: "Settings" })).toBeNull();
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Theme");
  fireEvent.click(within(view).getByRole("button", { name: "Back to Settings" }));
  expect(location.pathname).toBe("/settings");
  expect(within(view).queryByRole("heading", { level: 1 })).toBeNull();
  expect(menu()).toBeTruthy();
});

const overlays = () => screen.getByRole("region", { name: "Alerts & overlays" });

test("Alerts & overlays: Overlay widgets and Alerts (#440)", () => {
  history.replaceState(null, "", "/overlays");
  render(
    <App host={fakeCore([]).host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />,
  );
  const nav = within(overlays()).getByRole("navigation", { name: "Alerts & overlays" });
  expect(
    within(nav)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href")),
  ).toEqual(["/overlays/widgets", "/overlays/alerts"]);
  expect(within(overlays()).getByRole("heading", { level: 1 }).textContent).toBe("Overlay widgets");
  fireEvent.click(within(nav).getByRole("link", { name: "Alerts" }));
  expect(location.pathname).toBe("/overlays/alerts");
  // The alert queue settings (#346).
  expect(within(overlays()).getByRole("heading", { level: 1 }).textContent).toBe("Alerts");
  expect(within(overlays()).getByRole("status", { name: "Loading…" })).toBeTruthy();
});

test.each([
  ["/settings/overlayWidgets?view=dock", "/overlays/widgets?view=dock", "Overlay widgets"],
  ["/settings/alerts", "/overlays/alerts", "Alerts"],
])("the old Settings link %s is replaced by %s", (from, to, heading) => {
  history.replaceState(null, "", "/");
  history.pushState(null, "", from);
  const length = history.length;
  render(
    <App host={fakeCore([]).host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />,
  );
  expect(location.pathname + location.search).toBe(to);
  expect(history.length).toBe(length);
  expect(within(overlays()).getByRole("heading", { level: 1 }).textContent).toBe(heading);
});

const alertsLayout: Layout = {
  name: "Alerts",
  widgets: { "alerts-1": { widget: "core.alert-queue", settings: {} } },
  contexts: {
    desktop: { root: { tabs: ["alerts-1"], active: "alerts-1" } },
    dock: { root: { tabs: ["alerts-1"], active: "alerts-1" } },
  },
};
async function openFromWidget() {
  const core = fakeCore([]);
  render(
    <App
      host={core.host}
      coreAddress="127.0.0.1:4848"
      themes={fakeThemes().themes}
      layouts={createLayoutStore({ preset: alertsLayout })}
    />,
  );
  await core.open();
  core.frame("alerts", { paused: false, queue: [], history: [] });
  fireEvent.click(screen.getByRole("button", { name: "Alert settings" }));
  return overlays();
}

test("the Alert queue widget's link opens the Alerts page (#346)", async () => {
  const view = await openFromWidget();
  expect(location.pathname).toBe("/overlays/alerts");
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Alerts");
  const nav = within(view).getByRole("navigation", { name: "Alerts & overlays" });
  expect(within(nav).getByRole("link", { name: "Alerts" }).getAttribute("aria-current")).toBe(
    "page",
  );
});

test("dock: the widget's link goes straight to the Alerts page (#346)", async () => {
  history.replaceState(null, "", "/?view=dock");
  const view = await openFromWidget();
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Alerts");
  expect(within(view).getByRole("button", { name: "Back to Alerts & overlays" })).toBeTruthy();
});
