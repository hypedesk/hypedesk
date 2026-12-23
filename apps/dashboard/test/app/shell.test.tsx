// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "../../src/app/App.tsx";
import type { Layout } from "../../src/features/panel/layouts/layout.ts";
import * as presets from "../../src/features/panel/layouts/presets.ts";
import { createLayoutStore } from "../../src/features/panel/layouts/store.ts";
import { useChatStore } from "../../src/features/panel/widgets/chat/store.ts";
import { message } from "../features/panel/widgets/chat/messages.ts";
import { fakeCore } from "../support/fake-core.ts";
import { fakeThemes } from "../support/fake-themes.ts";

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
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
  // Settings is on the rail now (BRIEF §6 v26), not a top-bar gear.
  expect(within(top).queryByRole("button", { name: "Settings" })).toBeNull();
});

test("status bar: source states, core address and theme", async () => {
  const { core, status } = setup();
  await core.open();
  expect(within(status).getByText("Twitch (Streamer.bot) · connected")).toBeTruthy();
  expect(within(status).getByText("TikTok (TikFinity) · reconnecting")).toBeTruthy();
  expect(within(status).getByText("HypeDesk at 127.0.0.1:4848")).toBeTruthy();
  expect(within(status).getByText("Theme: Neutral")).toBeTruthy();
  core.frame("status", { sourceId: "tiktok:tikfinity", status: "connected" });
  expect(within(status).getByText("TikTok (TikFinity) · connected")).toBeTruthy();
});

test("compact status bar: connected sources as short text with a tooltip (#350)", async () => {
  history.replaceState(null, "", "/?view=dock");
  const { core, status } = setup();
  await core.open();
  const summary = within(status).getByTitle("1 of 2 sources connected");
  expect(summary.textContent).toBe("1/2");
  core.frame("status", { sourceId: "tiktok:tikfinity", status: "connected" });
  expect(within(status).getByTitle("2 of 2 sources connected").textContent).toBe("2/2");
});

test("status bar: says when the core is unreachable", () => {
  const { status } = setup();
  expect(within(status).getByText("HypeDesk does not answer · reconnecting")).toBeTruthy();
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

const tabTitle = (name: string) =>
  [...document.querySelectorAll(".hd-tab-title")].find((t) => t.textContent === name);

test("the Gaming preset: activity left with the user card as a tab, chat center, titled by name (issue 352)", () => {
  setup();
  const titles = [...document.querySelectorAll(".hd-tab-title")].map((t) => t.textContent);
  expect(titles).toEqual([
    "Activity feed",
    "Top gifters",
    "User card",
    "Unified chat",
    "Send message",
  ]);
  // The user card shares the Top gifters group instead of a fixed column.
  const group = (name: string) => tabTitle(name)?.closest(".dv-groupview");
  expect(group("User card")).toBe(group("Top gifters"));
  expect(isActive(tabTitle("Top gifters"))).toBe(true);
});

test("picking a chatter brings the user card tab to the front, once per pick (issue 352)", async () => {
  useChatStore.getState().clear();
  const { core } = setup();
  await core.open();
  expect(isActive(tabTitle("User card"))).toBe(false);
  act(() => useChatStore.getState().selectMessage(message(3)));
  expect(isActive(tabTitle("User card"))).toBe(true);
  // New messages from that user don't pull the card back after the streamer leaves it.
  fireEvent.pointerDown(tabTitle("Top gifters")?.closest(".dv-tab") as Element);
  expect(isActive(tabTitle("User card"))).toBe(false);
  act(() => useChatStore.getState().add(message(3, { id: "again" })));
  expect(isActive(tabTitle("User card"))).toBe(false);
  // Picking again (even the same user) does.
  act(() => useChatStore.getState().selectMessage(message(3)));
  expect(isActive(tabTitle("User card"))).toBe(true);
  useChatStore.getState().clear();
});

test("no preset duplicates the top bar's viewers or the status bar's connections (#200)", () => {
  for (const preset of Object.values(presets.PRESETS)) {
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
  fireEvent.click(screen.getByRole("button", { name: "Add widget" }));
  fireEvent.click(screen.getByRole("button", { name: "Add User card" }));
  expect(isActive(connectionTabs()[0])).toBe(false);
});

test("Settings opens on the language", () => {
  setup();
  expect(screen.queryByRole("combobox", { name: "Language" })).toBeNull();
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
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

test("dock view: the layout switcher is an icon that still opens the layout menu", () => {
  history.replaceState(null, "", "/?view=dock");
  const { top } = setup();
  const select = within(top).getByRole("combobox", { name: "Layout" }) as HTMLSelectElement;
  expect(select.value).toBe("gaming");
  expect(select.closest(".hd-layout-switch-icon")).toBeTruthy();
});

// Every compact context (dock and phone) keeps the layout's size in edit mode (#160, #378).
test.each(["dock", "mobile"])(
  "%s view: edit mode opens Add widget on demand, as an overlay with a close button",
  (view) => {
    history.replaceState(null, "", `/?view=${view}`);
    const { top } = setup();
    expect(screen.queryByRole("button", { name: "Add widget" })).toBeNull();
    fireEvent.click(within(top).getByRole("button", { name: "Edit layout" }));
    // The layout keeps the whole dock: no catalog column until asked for.
    expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
    const bar = screen.getByRole("group", { name: "Layout editing" });
    fireEvent.click(within(bar).getByRole("button", { name: "Add widget" }));
    const catalog = screen.getByRole("complementary", { name: "Add widget" });
    fireEvent.click(within(catalog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
    // Adding a widget closes it too, so the new panel is visible.
    fireEvent.click(within(bar).getByRole("button", { name: "Add widget" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Connection status" }));
    expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
  },
);

test("desktop view: the catalog opens on demand from the edit bar, with a close button (#375)", () => {
  const { top } = setup();
  fireEvent.click(within(top).getByRole("button", { name: "Edit layout" }));
  expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
  const bar = screen.getByRole("group", { name: "Layout editing" });
  fireEvent.click(within(bar).getByRole("button", { name: "Add widget" }));
  const catalog = screen.getByRole("complementary", { name: "Add widget" });
  fireEvent.click(within(catalog).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
});

test("top bar viewers: per platform with icons (no data hidden) or one unified total, persisted", async () => {
  const { core, top } = setup();
  await core.open();
  core.frame("stats", { platform: "tiktok", viewers: 8100, updatedAt: 1 });
  expect(within(top).getByRole("img", { name: "TikTok" })).toBeTruthy();
  expect(within(top).getByTitle("TikTok viewers").textContent).toBe("8,100");
  // Twitch is connected but reports no stats: no icon, no 0.
  expect(within(top).queryByRole("img", { name: "Twitch" })).toBeNull();

  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  fireEvent.click(screen.getByRole("link", { name: "Top bar viewers" }));
  const mode = screen.getByRole("combobox", { name: "Top bar viewers" }) as HTMLSelectElement;
  expect(mode.value).toBe("platforms");
  fireEvent.change(mode, { target: { value: "unified" } });
  expect(within(top).queryByTitle("TikTok viewers")).toBeNull();
  expect(within(top).getByTitle("Total viewers").textContent).toBe("8,100");
  expect(localStorage.getItem("hypedesk.viewerMode")).toBe("unified");
});
