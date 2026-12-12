// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Settings as a full section (#343): a grouped menu, one page per option, remembered.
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

function openSettings() {
  render(
    <App host={fakeCore([]).host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />,
  );
  fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: "Settings" }));
  return screen.getByRole("region", { name: "Settings" });
}
const menu = () => screen.getByRole("navigation", { name: "Settings" });

test("a grouped menu, one page at a time with one h1, starting on Language", () => {
  const view = openSettings();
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
  expect(within(view).getAllByRole("heading", { level: 1 })).toHaveLength(1);
  expect(
    within(menu()).getByRole("button", { name: "Language" }).getAttribute("aria-current"),
  ).toBe("page");
  expect(screen.getByRole("combobox", { name: "Language" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Shut down server" })).toBeNull();
});

test("choosing an entry shows its page, marks it current and focuses its heading", () => {
  const view = openSettings();
  fireEvent.click(within(menu()).getByRole("button", { name: "Server" }));
  const heading = within(view).getByRole("heading", { level: 1 });
  expect(heading.textContent).toBe("Server");
  expect(document.activeElement).toBe(heading);
  expect(within(menu()).getByRole("button", { name: "Server" }).getAttribute("aria-current")).toBe(
    "page",
  );
  expect(
    within(menu()).getByRole("button", { name: "Language" }).hasAttribute("aria-current"),
  ).toBe(false);
  expect(screen.getByRole("button", { name: "Shut down server" })).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Language" })).toBeNull();
});

test("the last page is remembered", () => {
  openSettings();
  fireEvent.click(within(menu()).getByRole("button", { name: "Record session (debug)" }));
  fireEvent.click(screen.getByRole("button", { name: "Back to dashboard" }));
  expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
  fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: "Settings" }));
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Record session (debug)");
  expect(localStorage.getItem("hypedesk.settingsPage")).toBe("recordSession");
});

test("Escape closes Settings", () => {
  openSettings();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
});

test("Keyboard shortcuts page opens the shortcut help", () => {
  openSettings();
  fireEvent.click(within(menu()).getByRole("button", { name: "Keyboard shortcuts" }));
  fireEvent.click(screen.getByRole("button", { name: "Show keyboard shortcuts" }));
  expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
});

test("dock: the menu is a list that drills down to a page with a back button", () => {
  history.replaceState(null, "", "/?view=dock");
  const view = openSettings();
  expect(within(view).queryByRole("heading", { level: 1 })).toBeNull();
  fireEvent.click(within(menu()).getByRole("button", { name: "Stream info" }));
  expect(screen.queryByRole("navigation", { name: "Settings" })).toBeNull();
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Stream info");
  fireEvent.click(within(view).getByRole("button", { name: "All settings" }));
  expect(within(view).queryByRole("heading", { level: 1 })).toBeNull();
  expect(menu()).toBeTruthy();
});

test.each(["dock", "mobile"])(
  "%s: a sheet with Close on top, on the menu and on a page (#350)",
  (view) => {
    history.replaceState(null, "", `/?view=${view}`);
    let region = openSettings();
    expect(within(region).queryByRole("button", { name: "Back to dashboard" })).toBeNull();
    fireEvent.click(within(region).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();

    fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: "Settings" }));
    region = screen.getByRole("region", { name: "Settings" });
    fireEvent.click(within(menu()).getByRole("button", { name: "Stream info" }));
    fireEvent.click(within(region).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
  },
);

test("Overlays → Alerts holds the alert queue settings (#346)", () => {
  const view = openSettings();
  fireEvent.click(within(menu()).getByRole("button", { name: "Alerts" }));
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

test("the Alert queue widget's link opens Settings on Alerts (#346)", async () => {
  localStorage.setItem("hypedesk.settingsPage", "language");
  const view = await openFromWidget();
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Alerts");
  expect(within(menu()).getByRole("button", { name: "Alerts" }).getAttribute("aria-current")).toBe(
    "page",
  );
  expect(localStorage.getItem("hypedesk.settingsPage")).toBe("alerts");
});

test("dock: the widget's link goes straight to the Alerts page (#346)", async () => {
  history.replaceState(null, "", "/?view=dock");
  const view = await openFromWidget();
  expect(within(view).getByRole("heading", { level: 1 }).textContent).toBe("Alerts");
  expect(within(view).getByRole("button", { name: "All settings" })).toBeTruthy();
});
