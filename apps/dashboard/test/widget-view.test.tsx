// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { defineWidget } from "@hypedesk/widget-sdk";
import { act, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { z } from "zod";
import type { Layout } from "../src/layout.ts";
import { createLayoutStore } from "../src/layouts-store.ts";
import { WidgetView } from "../src/WidgetView.tsx";
import { fakeCore } from "./fake-core.ts";
import { fakeThemes } from "./fake-themes.ts";

const greeter = defineWidget({
  id: "community.greeter",
  name: "Greeter",
  description: "",
  icon: "chat",
  category: "chat",
  minSize: { width: 240, height: 200 },
  settingsSchema: z.object({ greeting: z.string() }),
  defaultSettings: { greeting: "hello" },
  component: ({ settings }) => <p>{settings.greeting}</p>,
});
const registry = { get: (id: string) => (id === greeter.id ? greeter : undefined) };

const layout = (greeting: string): Layout => ({
  name: "Test",
  widgets: {
    "a-1": { widget: "community.greeter", settings: { greeting } },
    "b-1": { widget: "community.greeter", settings: { greeting: "other" } },
  },
  contexts: { desktop: { root: { tabs: ["a-1", "b-1"] } } },
});

/** A layout store over a fake /api/layouts whose stored greeting the test can change. */
function setup(instanceId: string) {
  const stored = { greeting: "hi from settings" };
  const store = createLayoutStore({
    preset: layout("preset"),
    base: "http://127.0.0.1:4848",
    fetch: (async (url: string) =>
      Response.json(
        new URL(url).pathname === "/api/layouts"
          ? { active: "main", layouts: [{ id: "main" }] }
          : layout(stored.greeting),
      )) as never,
  });
  const core = fakeCore();
  const themes = fakeThemes();
  render(
    <WidgetView
      instanceId={instanceId}
      layouts={store}
      registry={registry}
      host={core.host}
      themes={themes.themes}
    />,
  );
  return { store, core, themes, stored };
}

test("renders only that instance, with its settings from the stored layout (#262)", async () => {
  const { store } = setup("a-1");
  await act(() => store.load());
  expect(screen.getByText("hi from settings")).toBeTruthy();
  expect(screen.queryByText("other")).toBeNull();
  expect(document.querySelector(".hd-app, .dv-tab")).toBeNull();
});

test("reloads layouts and themes when the core says they changed (#262)", async () => {
  const { store, core, themes, stored } = setup("a-1");
  await act(() => store.load());
  stored.greeting = "edited";
  core.frame("changed", "layouts");
  await act(async () => {});
  expect(screen.getByText("edited")).toBeTruthy();
  const before = themes.requests.length;
  core.frame("changed", "theme");
  await act(async () => {});
  expect(themes.requests.length).toBe(before + 1);
});

test("an unknown instance says so instead of rendering nothing (#262)", async () => {
  const { store } = setup("gone-1");
  await act(() => store.load());
  expect(screen.getByText(/not in any layout/)).toBeTruthy();
});
