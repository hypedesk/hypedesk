// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Two windows (the desktop app and the OBS dock) on one core (#517), through the whole app.
import { createWidgetRegistry, defineWidget } from "@hypedesk/widget-sdk";
import type { Layout } from "@hypedesk/widget-sdk/layout";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { useEffect } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { App } from "../../src/app/App.tsx";
import { createLayoutStore } from "../../src/features/panel/layouts/store.ts";
import { fakeCore } from "../support/fake-core.ts";
import { fakeThemes } from "../support/fake-themes.ts";
import { layoutCore } from "../support/layout-core.ts";

const mounted: string[] = [];
const probe = defineWidget({
  id: "test.probe",
  name: "Probe",
  description: "",
  icon: "chat",
  category: "utility",
  settingsSchema: z.object({ n: z.number() }),
  defaultSettings: { n: 0 },
  component: function Probe({ instanceId, settings, setSettings }) {
    useEffect(() => void mounted.push(instanceId), [instanceId]);
    return (
      <button type="button" onClick={() => setSettings({ n: settings.n + 1 })}>
        {`${instanceId}: ${settings.n}`}
      </button>
    );
  },
});
const registry = createWidgetRegistry();
registry.register(probe);

const layout: Layout = {
  name: "Shared",
  widgets: {
    "p-1": { widget: "test.probe", settings: {} },
    "p-2": { widget: "test.probe", settings: {} },
    "p-3": { widget: "test.probe", settings: {} },
  },
  contexts: {
    desktop: {
      root: {
        split: "row",
        children: [
          { size: 0.5, tabs: ["p-1"] },
          { size: 0.25, tabs: ["p-2"] },
          { size: 0.25, tabs: ["p-3"] },
        ],
      },
    },
  },
};

const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));
beforeEach(() => {
  mounted.length = 0;
});

async function openWindow(core: ReturnType<typeof layoutCore>) {
  const live = fakeCore([]);
  const store = createLayoutStore({
    preset: layout,
    base: "http://core",
    fetch: core.fetch,
    saveDelay: 5,
    retryDelay: 10,
  });
  const { themes, requests } = fakeThemes();
  let connected = true;
  core.clients.add((id) => {
    if (connected) void live.frame("changed", { what: "layouts", id });
  });
  const { container } = render(
    <App
      host={live.host}
      layouts={store}
      widgets={registry as never}
      coreAddress="core"
      themes={themes}
    />,
  );
  await act(() => store.load());
  await live.open();
  await wait(20);
  return {
    live,
    requests,
    ui: within(container),
    groups: () => container.querySelectorAll(".dv-groupview").length,
    drop: () => {
      connected = false;
      live.drop();
    },
    reopen: async () => {
      connected = true;
      await live.open();
    },
  };
}

test("both editing: a change in one shows in the other, which neither remounts nor saves it", async () => {
  const core = layoutCore({ a: layout }, "a");
  const [a, b] = [await openWindow(core), await openWindow(core)];
  fireEvent.click(a.ui.getByRole("button", { name: "Edit layout" }));
  fireEvent.click(b.ui.getByRole("button", { name: "Edit layout" }));
  mounted.length = 0;

  // A widget's settings.
  fireEvent.click(a.ui.getByRole("button", { name: "p-2: 0" }));
  await waitFor(() => expect(b.ui.getByRole("button", { name: "p-2: 1" })).toBeTruthy());
  // The arrangement: p-1 goes.
  fireEvent.click(a.ui.getAllByRole("button", { name: "Remove Probe" })[0] as HTMLElement);
  await waitFor(() => expect(b.ui.queryByText("p-1: 0")).toBeNull());
  expect(b.groups()).toBe(2);
  await wait(100);
  expect(core.writes).toEqual(["PUT a", "PUT a"]);
  expect(mounted).toEqual([]);

  // The second window's next edit keeps the first one's.
  fireEvent.click(b.ui.getByRole("button", { name: "p-3: 0" }));
  await waitFor(() => expect(a.ui.getByRole("button", { name: "p-3: 1" })).toBeTruthy());
  expect(core.stored.a?.widgets).toEqual({
    "p-2": { widget: "test.probe", settings: { n: 1 } },
    "p-3": { widget: "test.probe", settings: { n: 1 } },
  });
});

test("a change missed while the socket was down shows after the reconnect, and so does the theme", async () => {
  const core = layoutCore({ a: layout }, "a");
  const [a, b] = [await openWindow(core), await openWindow(core)];
  b.drop();
  fireEvent.click(a.ui.getByRole("button", { name: "p-2: 0" }));
  await waitFor(() => expect(core.writes).toEqual(["PUT a"]));
  await wait(20);
  expect(b.ui.getByRole("button", { name: "p-2: 0" })).toBeTruthy();
  const themeReads = b.requests.length;
  await b.reopen();
  await waitFor(() => expect(b.ui.getByRole("button", { name: "p-2: 1" })).toBeTruthy());
  expect(b.requests.length).toBe(themeReads + 1);
  // A theme changed in another window.
  b.live.frame("changed", { what: "theme" });
  expect(b.requests.length).toBe(themeReads + 2);
});

test("status bar: says that nothing is saved until the layouts load", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const core = layoutCore({ a: layout }, "a");
  core.fail = 500;
  const { ui } = await openWindow(core);
  const status = within(ui.getByRole("contentinfo"));
  expect(status.getByText(/changes are not being saved/)).toBeTruthy();
  core.fail = 0;
  await waitFor(() => expect(status.queryByText(/changes are not being saved/)).toBeNull());
  error.mockRestore();
});
