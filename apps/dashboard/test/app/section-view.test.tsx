// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Sections (BRIEF §6 v26, #438) in the Settings layout (#343, #350): a menu of links, one page per
// URL, drill-down in the dock and on a phone.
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

test("the menu lists every page as a link; choosing one changes the URL, shows it, marks it and focuses its heading", () => {
  const view = renderAt("/settings");
  expect(
    within(menu())
      .getAllByRole("link")
      .map((a) => a.getAttribute("href")),
  ).toEqual([
    "/settings/language",
    "/settings/viewers",
    "/settings/setup",
    "/settings/theme",
    "/settings/shortcuts",
    "/settings/recordSession",
    "/settings/server",
    "/settings/about",
  ]);
  const heading = within(view).getByRole("heading", { level: 1 });
  expect(heading.textContent).toBe("Language");
  expect(document.activeElement).toBe(heading);
  fireEvent.click(within(menu()).getByRole("link", { name: "Server" }));
  expect(location.pathname).toBe("/settings/server");
  const next = within(view).getByRole("heading", { level: 1 });
  expect(next.textContent).toBe("Server");
  expect(document.activeElement).toBe(next);
  expect(within(menu()).getByRole("link", { name: "Server" }).getAttribute("aria-current")).toBe(
    "page",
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

// The mapping of every old page lives in lib/routes.test.tsx; this checks the app applies it.
test("an old Settings link opens its new page and replaces the URL, so Back does not return", () => {
  history.replaceState(null, "", "/");
  history.pushState(null, "", "/settings/obs?view=desktop");
  const length = history.length;
  render(
    <App host={fakeCore([]).host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />,
  );
  expect(location.pathname + location.search).toBe("/connections/obs?view=desktop");
  expect(history.length).toBe(length);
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
