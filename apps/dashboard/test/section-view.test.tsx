// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Sections (BRIEF §6 v26, #438) in the Settings layout (#343, #350): a grouped menu of links, one
// page per URL, drill-down in the dock and on a phone.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { App } from "../src/App.tsx";
import type { Layout } from "../src/layout.ts";
import { createLayoutStore } from "../src/layouts-store.ts";
import { fakeCore } from "./fake-core.ts";
import { fakeThemes } from "./fake-themes.ts";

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
  expect(groups).toEqual([
    "General",
    "Connections",
    "OBS",
    "Overlays",
    "Stream",
    "Appearance",
    "Advanced",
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

test("the page is not remembered in localStorage any more", () => {
  renderAt("/settings");
  fireEvent.click(within(menu()).getByRole("link", { name: "Theme" }));
  expect(localStorage.getItem("hypedesk.settingsPage")).toBeNull();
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

test("a section with no pages yet points to Settings", () => {
  history.replaceState(null, "", "/stream");
  render(
    <App host={fakeCore([]).host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />,
  );
  const view = screen.getByRole("region", { name: "Stream" });
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Stream");
  expect(within(view).queryByRole("navigation")).toBeNull();
  fireEvent.click(within(view).getByRole("link", { name: "Open Settings" }));
  expect(location.pathname).toBe("/settings");
});

test("dock: the menu drills down to a page and back, through the URL", () => {
  const view = renderAt("/settings?view=dock");
  expect(within(view).queryByRole("heading", { level: 1 })).toBeNull();
  fireEvent.click(within(menu()).getByRole("link", { name: "Stream info" }));
  expect(location.pathname + location.search).toBe("/settings/streamInfo?view=dock");
  expect(screen.queryByRole("navigation", { name: "Settings" })).toBeNull();
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Stream info");
  fireEvent.click(within(view).getByRole("button", { name: "Back to Settings" }));
  expect(location.pathname).toBe("/settings");
  expect(within(view).queryByRole("heading", { level: 1 })).toBeNull();
  expect(menu()).toBeTruthy();
});

test.each(["dock", "mobile"])(
  "%s: a sheet with Close on top that returns to Panel (#350)",
  (view) => {
    let region = renderAt(`/settings/streamInfo?view=${view}`);
    fireEvent.click(within(region).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    expect(location.pathname + location.search).toBe(`/?view=${view}`);
    // Until the bottom bar (#439), the top bar's gear opens Settings here.
    fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: "Settings" }));
    region = screen.getByRole("region", { name: "Settings" });
    expect(within(region).queryByRole("heading", { level: 1 })).toBeNull();
  },
);

test("Overlays → Alerts holds the alert queue settings (#346)", () => {
  const view = renderAt("/settings/alerts");
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Alerts");
  expect(within(view).getByRole("status", { name: "Loading…" })).toBeTruthy();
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
  return screen.getByRole("region", { name: "Settings" });
}

test("the Alert queue widget's link opens the Alerts page (#346)", async () => {
  const view = await openFromWidget();
  expect(location.pathname).toBe("/settings/alerts");
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Alerts");
  expect(within(menu()).getByRole("link", { name: "Alerts" }).getAttribute("aria-current")).toBe(
    "page",
  );
});

test("dock: the widget's link goes straight to the Alerts page (#346)", async () => {
  history.replaceState(null, "", "/?view=dock");
  const view = await openFromWidget();
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Alerts");
  expect(within(view).getByRole("button", { name: "Back to Settings" })).toBeTruthy();
});
