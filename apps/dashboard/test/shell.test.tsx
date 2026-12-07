// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { setLanguage } from "../src/i18n.ts";
import type { Layout } from "../src/layout.ts";
import { createLayoutStore } from "../src/layouts-store.ts";
import * as presets from "../src/presets.ts";
import { fakeCore } from "./fake-core.ts";
import { fakeThemes } from "./fake-themes.ts";

afterEach(() => {
  vi.useRealTimers();
  act(() => setLanguage("en"));
  localStorage.clear();
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
});

const caps = {};
const sources = [
  {
    id: "twitch:streamerbot",
    platform: "twitch",
    kind: "streamerbot",
    capabilities: caps,
    status: "connected",
  },
  {
    id: "tiktok:tikfinity",
    platform: "tiktok",
    kind: "tikfinity",
    capabilities: caps,
    status: "reconnecting",
  },
];

function setup() {
  const core = fakeCore(sources);
  render(<App host={core.host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />);
  const top = screen.getByRole("banner");
  const status = screen.getByRole("contentinfo");
  return { core, top, status };
}

test("top bar: mark, viewers placeholder until stats arrive, uptime placeholder, layout, buttons", () => {
  const { top } = setup();
  expect(within(top).getByText("HypeDesk")).toBeTruthy();
  expect(within(top).getByTitle("Total viewers").textContent).toBe("—");
  expect(within(top).getByTitle("Uptime not available yet").textContent).toBe("--:--:--");
  expect((within(top).getByRole("combobox", { name: "Layout" }) as HTMLSelectElement).value).toBe(
    "gaming",
  );
  expect(within(top).getByRole("button", { name: "Edit layout" })).toBeTruthy();
  expect(within(top).getByRole("button", { name: "Settings" })).toBeTruthy();
});

test("top bar: total viewers and per-platform breakdown from the core's stats", async () => {
  const { core, top } = setup();
  await core.open();
  core.frame("stats", { platform: "twitch", viewers: 124, updatedAt: 1 });
  core.frame("stats", { platform: "kick", viewers: 1087, updatedAt: 1 });
  expect(within(top).getByTitle("Total viewers").textContent).toBe("1,211");
  expect(within(top).getByTitle("Twitch viewers").textContent).toBe("124");
  expect(within(top).getByTitle("Kick viewers").textContent).toBe("1,087");
  expect(within(top).queryByTitle("TikTok viewers")).toBeNull();
});

test("status bar: source states, core address and theme", async () => {
  const { core, status } = setup();
  await core.open();
  expect(within(status).getByText("Twitch (Streamer.bot) · connected")).toBeTruthy();
  expect(within(status).getByText("TikTok (TikFinity) · reconnecting")).toBeTruthy();
  expect(within(status).getByText("Core 127.0.0.1:4848")).toBeTruthy();
  expect(within(status).getByText("Theme: Neutral")).toBeTruthy();
  core.frame("status", { sourceId: "tiktok:tikfinity", status: "connected" });
  expect(within(status).getByText("TikTok (TikFinity) · connected")).toBeTruthy();
});

test("status bar: says when the core is unreachable", () => {
  const { status } = setup();
  expect(within(status).getByText("Core offline · reconnecting")).toBeTruthy();
});

test("status bar: says while layout changes fail to save, and when they are saved again (#209)", async () => {
  let down = true;
  const http = (async (_url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "GET") return Response.json({ active: null, layouts: [] });
    return new Response(null, { status: down ? 503 : 204 });
  }) as typeof fetch;
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const layouts = createLayoutStore({
    preset: presets.gaming,
    base: "http://core",
    fetch: http,
    retryDelay: 20,
  });
  const core = fakeCore(sources);
  render(
    <App
      host={core.host}
      layouts={layouts}
      coreAddress="127.0.0.1:4848"
      themes={fakeThemes().themes}
    />,
  );
  const status = screen.getByRole("contentinfo");
  void layouts.load();
  expect(
    await within(status).findByText("Layout changes not saved: retrying in 1 s (attempt 1)"),
  ).toBeTruthy();
  down = false;
  expect(await within(status).findByText("Layout changes saved")).toBeTruthy();
  error.mockRestore();
});

test("the Gaming preset: activity left, chat center, user card right, titled by name", () => {
  setup();
  const titles = [...document.querySelectorAll(".hd-tab-title")].map((t) => t.textContent);
  expect(titles).toEqual([
    "Activity feed",
    "Top gifters",
    "Unified chat",
    "Send message",
    "User card",
  ]);
});

test("no preset duplicates the top bar's viewers or the status bar's connections (#200)", () => {
  for (const preset of Object.values(presets)) {
    const widgets = Object.values(preset.widgets).map((w) => w.widget);
    expect(widgets).not.toContain("core.viewer-metrics");
    expect(widgets).not.toContain("core.connection-status");
  }
});

const connectionTabs = () =>
  [...document.querySelectorAll(".hd-tab-title")].filter(
    (t) => t.textContent === "Connection status",
  );
const isActive = (el: Element | undefined) =>
  el?.closest(".dv-tab")?.classList.contains("dv-active-tab");

function openConnections(status: HTMLElement) {
  fireEvent.click(
    within(status).getByRole("button", {
      name: "Twitch (Streamer.bot) · connected: show connection details",
    }),
  );
}

test("a status bar source opens the Connection status panel once (#200)", async () => {
  const { core, status } = setup();
  await core.open();
  expect(connectionTabs()).toHaveLength(0);
  openConnections(status);
  expect(connectionTabs()).toHaveLength(1);
  openConnections(status);
  expect(connectionTabs()).toHaveLength(1);
  expect(isActive(connectionTabs()[0])).toBe(true);
});

test("a status bar source focuses a Connection status panel already open, no duplicate (#200)", async () => {
  const layout: Layout = {
    name: "Saved",
    widgets: {
      "user-1": { widget: "core.user-card", settings: {} },
      "connections-1": { widget: "core.connection-status", settings: {} },
    },
    contexts: {
      desktop: { root: { tabs: ["connections-1", "user-1"], active: "user-1" } },
    },
  };
  const core = fakeCore(sources);
  render(
    <App
      host={core.host}
      coreAddress="127.0.0.1:4848"
      themes={fakeThemes().themes}
      layouts={createLayoutStore({ preset: layout })}
    />,
  );
  await core.open();
  expect(isActive(connectionTabs()[0])).toBe(false);
  openConnections(screen.getByRole("contentinfo"));
  expect(connectionTabs()).toHaveLength(1);
  expect(isActive(connectionTabs()[0])).toBe(true);
});

test("a focus request applies once: later layout changes don't steal the focus back (#200)", async () => {
  const core = fakeCore(sources);
  render(<App host={core.host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />);
  await core.open();
  openConnections(screen.getByRole("contentinfo"));
  expect(isActive(connectionTabs()[0])).toBe(true);
  // Adding a widget changes the layout and activates the new panel in the same group.
  fireEvent.click(screen.getByRole("button", { name: "Edit layout" }));
  fireEvent.click(screen.getByRole("button", { name: "Add User card" }));
  expect(isActive(connectionTabs()[0])).toBe(false);
});

test("panel titles follow the UI language", () => {
  setup();
  act(() => setLanguage("es"));
  expect(screen.getByText("Chat unificado")).toBeTruthy();
});

test("settings opens a side panel with the language", () => {
  const { top } = setup();
  expect(screen.queryByRole("combobox", { name: "Language" })).toBeNull();
  fireEvent.click(within(top).getByRole("button", { name: "Settings" }));
  expect(screen.getByRole("combobox", { name: "Language" })).toBeTruthy();
});

test("dock view: compact top bar keeps viewers and icon-only buttons", async () => {
  history.replaceState(null, "", "/?view=dock");
  const { core, top, status } = setup();
  await core.open();
  core.frame("stats", { platform: "tiktok", viewers: 8100, updatedAt: 1 });
  expect(within(top).getByText("HD")).toBeTruthy();
  expect(within(top).getByTitle("TikTok viewers").textContent).toBe("8.1K");
  expect(within(top).getByRole("button", { name: "Edit layout" }).textContent).toBe("");
  expect(within(status).queryByText("Theme: Neutral")).toBeNull();
  expect(within(status).getByTitle("Twitch (Streamer.bot) · connected")).toBeTruthy();
});

test("uptime counts from the earliest startedAt among live platforms and ticks", async () => {
  const { core, top } = setup();
  await core.open();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(10_000_000);
  core.frame("stats", {
    platform: "twitch",
    viewers: 1,
    updatedAt: 1,
    startedAt: 10_000_000 - 3_661_000,
  });
  core.frame("stats", {
    platform: "kick",
    viewers: 1,
    updatedAt: 1,
    startedAt: 10_000_000 - 60_000,
  });
  core.frame("stats", { platform: "tiktok", viewers: 1, updatedAt: 1 });
  expect(within(top).getByTitle("Live uptime").textContent).toBe("01:01:01");
  act(() => vi.advanceTimersByTime(1000));
  expect(within(top).getByTitle("Live uptime").textContent).toBe("01:01:02");
});

test("uptime stays a placeholder when no platform reports a start", async () => {
  const { core, top } = setup();
  await core.open();
  core.frame("stats", { platform: "twitch", viewers: 1, updatedAt: 1 });
  expect(within(top).getByTitle("Uptime not available yet").textContent).toBe("--:--:--");
});

test("dock view: the layout switcher is an icon that still opens the layout menu", () => {
  history.replaceState(null, "", "/?view=dock");
  const { top } = setup();
  const select = within(top).getByRole("combobox", { name: "Layout" }) as HTMLSelectElement;
  expect(select.value).toBe("gaming");
  expect(select.closest(".hd-layout-switch-icon")).toBeTruthy();
});

test("dock view: edit mode opens Add widget on demand, as an overlay with a close button", () => {
  history.replaceState(null, "", "/?view=dock");
  const { top } = setup();
  expect(within(top).queryByRole("button", { name: "Add widget" })).toBeNull();
  fireEvent.click(within(top).getByRole("button", { name: "Edit layout" }));
  // The layout keeps the whole dock: no catalog column until asked for.
  expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
  fireEvent.click(within(top).getByRole("button", { name: "Add widget" }));
  const catalog = screen.getByRole("complementary", { name: "Add widget" });
  fireEvent.click(within(catalog).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
  // Adding a widget closes it too, so the new panel is visible.
  fireEvent.click(within(top).getByRole("button", { name: "Add widget" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Connection status" }));
  expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
});
