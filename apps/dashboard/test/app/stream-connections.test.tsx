// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// The Connections section (BRIEF §6 v26, #441) and the Connection status widget's setup link.
import { WidgetHostProvider } from "@hypedesk/widget-sdk";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { App } from "../../src/app/App.tsx";
import { connectionStatus } from "../../src/features/panel/widgets/connection-status/index.tsx";
import { NavigateContext, type Route } from "../../src/lib/routes.ts";
import { fakeCore } from "../support/fake-core.ts";
import { fakeThemes } from "../support/fake-themes.ts";

afterEach(() => {
  localStorage.clear();
  history.replaceState(null, "", "/");
});

function renderAt(url: string, name: string) {
  history.replaceState(null, "", url);
  render(
    <App host={fakeCore([]).host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />,
  );
  return screen.getByRole("region", { name });
}
const h1 = (view: HTMLElement) => within(view).getByRole("heading", { level: 1 }).textContent;

test("Connections lists Sources, the Streamer.bot action pack and OBS, as links", () => {
  const view = renderAt("/connections", "Connections");
  const menu = within(view).getByRole("navigation", { name: "Connections" });
  expect(
    within(menu)
      .getAllByRole("link")
      .map((a) => [a.textContent, a.getAttribute("href")]),
  ).toEqual([
    ["Sources", "/connections/sources"],
    ["Streamer.bot action pack", "/connections/bridge-pack"],
    ["OBS", "/connections/obs"],
  ]);
  expect(h1(view)).toBe("Sources");
  fireEvent.click(within(menu).getByRole("link", { name: "Streamer.bot action pack" }));
  expect(location.pathname).toBe("/connections/bridge-pack");
  expect(h1(view)).toBe("Streamer.bot action pack");
});

test("Connections → OBS offers the dock URL with Copy", () => {
  const view = renderAt("/connections/obs", "Connections");
  expect(within(view).getByRole("button", { name: "Copy dock URL" })).toBeTruthy();
});

function statusWidget(list: unknown[], navigate?: (r: Route) => void) {
  const core = fakeCore(list);
  const Widget = connectionStatus.component;
  render(
    <WidgetHostProvider host={core.host}>
      <NavigateContext value={navigate}>
        <Widget instanceId="connections-1" settings={{}} setSettings={() => {}} />
      </NavigateContext>
    </WidgetHostProvider>,
  );
  return core;
}
const source = (status: string) => ({
  id: "twitch:streamerbot",
  platform: "twitch",
  kind: "streamerbot",
  capabilities: {},
  status,
});

test.each([
  ["no sources", []],
  ["a source that is not connected", [source("error")]],
])(
  "the Connection status widget offers setup on Connections → Sources with %s",
  async (_, list) => {
    const routes: Route[] = [];
    await statusWidget(list, (r) => routes.push(r)).open();
    fireEvent.click(screen.getByRole("button", { name: "Set up sources" }));
    expect(routes).toEqual([{ section: "connections", page: "sources" }]);
  },
);

test("the Connection status widget offers no setup when every source is connected, or outside the app", async () => {
  await statusWidget([source("connected")], () => {}).open();
  expect(screen.queryByRole("button", { name: "Set up sources" })).toBeNull();
  document.body.innerHTML = "";
  await statusWidget([]).open();
  expect(screen.queryByRole("button", { name: "Set up sources" })).toBeNull();
});
