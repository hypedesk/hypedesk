// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { defineWidget } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { z } from "zod";
import type { Layout } from "../../../src/features/panel/layouts/layout.ts";
import { WidgetView } from "../../../src/features/panel/WidgetView.tsx";
import { fakeCore } from "../../support/fake-core.ts";
import { fakeThemes } from "../../support/fake-themes.ts";

const greeter = defineWidget({
  id: "community.greeter",
  name: "Greeter",
  description: "",
  icon: "chat",
  category: "chat",
  minSize: { width: 240, height: 200 },
  settingsSchema: z.object({ greeting: z.string() }),
  defaultSettings: { greeting: "hello" },
  // A widget that edits its own settings, like Quick notes.
  component: ({ settings, setSettings }) => (
    <button type="button" onClick={() => setSettings({ greeting: "typed in OBS" })}>
      {settings.greeting}
    </button>
  ),
});
const registry = { get: (id: string) => (id === greeter.id ? greeter : undefined) };

const layout = (widgets: Record<string, string>): Layout => ({
  name: "Test",
  widgets: Object.fromEntries(
    Object.entries(widgets).map(([id, greeting]) => [
      id,
      { widget: "community.greeter", settings: { greeting } },
    ]),
  ),
  contexts: { desktop: { root: { tabs: Object.keys(widgets) } } },
});

const DEBOUNCE = 20;
const wait = (ms = DEBOUNCE * 3) => act(() => new Promise((r) => setTimeout(r, ms)));

/** A fake /api/layouts: `other` is active, `main` holds a-1. `gate` holds the next layout GET. */
async function setup(instanceId = "a-1") {
  const stored: Record<string, Layout> = {
    main: layout({ "a-1": "hi from settings", "b-1": "other" }),
    other: layout({ "c-1": "elsewhere" }),
  };
  const requests: string[] = [];
  let gate: Promise<void> | undefined;
  const fetch = async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    requests.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/api/layouts")
      return Response.json({ active: "other", layouts: [{ id: "main" }, { id: "other" }] });
    const held = gate;
    gate = undefined;
    const body = stored[decodeURIComponent(path.slice("/api/layouts/".length))];
    await held;
    return body ? Response.json(body) : Response.json({ error: "unknown_layout" }, { status: 404 });
  };
  const core = fakeCore();
  const themes = fakeThemes();
  render(
    <WidgetView
      instanceId={instanceId}
      base="http://127.0.0.1:4848"
      fetch={fetch as typeof globalThis.fetch}
      registry={registry}
      host={core.host}
      themes={themes.themes}
      debounceMs={DEBOUNCE}
    />,
  );
  // The page loads once the socket is open, so a reconnect reloads what it may have missed.
  await core.open();
  const hold = () => {
    let release!: () => void;
    gate = new Promise((r) => {
      release = r;
    });
    return () => act(async () => release());
  };
  return { core, themes, stored, requests, hold };
}

test("renders only that instance, with its settings, found in any stored layout (#262)", async () => {
  await setup();
  await wait();
  expect(screen.getByText("hi from settings")).toBeTruthy();
  expect(screen.queryByText("other")).toBeNull();
  expect(document.querySelector(".hd-app, .dv-tab")).toBeNull();
});

test("is read-only: a widget editing its settings never writes the layout (#262)", async () => {
  const { requests } = await setup();
  await wait();
  fireEvent.click(screen.getByText("hi from settings"));
  await wait();
  expect(requests.every((r) => r.startsWith("GET "))).toBe(true);
  expect(requests.some((r) => r.startsWith("PUT /api/layouts"))).toBe(false);
});

test("a burst of changes to its layout fetches only that layout, once (#262)", async () => {
  const { core, stored, requests } = await setup();
  await wait();
  requests.length = 0;
  stored.main = layout({ "a-1": "edited" });
  for (let i = 0; i < 3; i++) await core.frame("changed", { what: "layouts", id: "main" });
  await core.frame("changed", { what: "layouts", id: "other" });
  await wait();
  expect(requests).toEqual(["GET /api/layouts/main"]);
  expect(screen.getByText("edited")).toBeTruthy();
});

test("a slower, older response does not overwrite a newer one (#262)", async () => {
  const { core, stored, hold } = await setup();
  await wait();
  stored.main = layout({ "a-1": "old" });
  const release = hold();
  await core.frame("changed", { what: "layouts", id: "main" });
  await wait();
  stored.main = layout({ "a-1": "new" });
  await core.frame("changed", { what: "layouts", id: "main" });
  await wait();
  expect(screen.getByText("new")).toBeTruthy();
  await release();
  await wait();
  expect(screen.getByText("new")).toBeTruthy();
});

test("follows theme changes, and reloads theme and layout after a reconnect (#262)", async () => {
  const { core, themes, stored, requests } = await setup();
  await wait();
  const before = themes.requests.length;
  await core.frame("changed", { what: "theme" });
  await wait();
  expect(themes.requests.length).toBe(before + 1);
  // Frames sent while the socket was down are lost: a reconnect reloads both.
  stored.main = layout({ "a-1": "missed" });
  requests.length = 0;
  await core.drop();
  await core.open();
  await wait();
  expect(requests).toContain("GET /api/layouts/main");
  expect(themes.requests.length).toBe(before + 2);
  expect(screen.getByText("missed")).toBeTruthy();
});

test("an instance in no layout says so (#262)", async () => {
  await setup("gone-1");
  await wait();
  expect(screen.getByText(/not in any layout/)).toBeTruthy();
});
