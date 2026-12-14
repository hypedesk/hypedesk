// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import type { AlertState, StreamEvent } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  AlertsContext,
  alertQueue,
} from "../../../../src/features/panel/widgets/alert-queue/index.tsx";
import { setLanguage } from "../../../../src/lib/i18n.ts";
import { NavigateContext } from "../../../../src/lib/routes.ts";
import { fakeCore } from "../../../support/fake-core.ts";
import { settle } from "../../../support/helpers.ts";

const user = (displayName: string) => ({
  platform: "twitch" as const,
  id: displayName,
  login: displayName,
  displayName,
  badges: [],
  roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
});
const alert = (id: string, e: Partial<StreamEvent> & Pick<StreamEvent, "type">) => ({
  id,
  event: {
    id,
    platform: "twitch" as const,
    sourceId: "twitch:streamerbot",
    timestamp: 1,
    user: user(`viewer_${id}`),
    ...e,
  },
});
const CURRENT = {
  alert: alert("a1", { type: "cheer", amount: 100 }),
  startedAt: 1,
  endsAt: 2,
  play: 1,
};
const STATE: AlertState = {
  paused: false,
  current: CURRENT,
  queue: [alert("a2", { type: "follow" }), alert("a3", { type: "giftSub", amount: 20 })],
  history: [alert("a0", { type: "raid", amount: 12 })],
};

let requests: { method: string; path: string; body?: unknown }[];
beforeEach(() => {
  requests = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url, "http://127.0.0.1").pathname;
      const method = init?.method ?? "GET";
      requests.push({ method, path, body: init?.body && JSON.parse(String(init.body)) });
      if (path === "/api/alerts/replay/nope") return new Response("{}", { status: 404 });
      return new Response(null, { status: 204 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  void setLanguage("en");
});

const mount = async (state?: AlertState) => {
  const core = fakeCore();
  const Queue = alertQueue.component;
  render(
    <AlertsContext value={core.host.alerts}>
      <Queue instanceId="alerts-1" settings={{}} setSettings={() => {}} />
    </AlertsContext>,
  );
  await core.open();
  if (state) core.frame("alerts", state);
  return core;
};
const posts = () => requests.filter((r) => r.method !== "GET").map((r) => `${r.method} ${r.path}`);

test("shows a skeleton until the core sends the queue", async () => {
  const core = await mount();
  expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
  core.frame("alerts", STATE);
  expect(screen.queryByRole("status", { name: "Loading…" })).toBeNull();
});

test("shows now playing, the upcoming list and the history", async () => {
  await mount(STATE);
  const now = screen.getByRole("region", { name: "Now playing" });
  expect(now.textContent).toContain("viewer_a1");
  expect(now.textContent).toContain("Cheer: 100 bits");
  const upcoming = within(screen.getByRole("region", { name: "Up next (2)" }));
  expect(upcoming.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    expect.stringContaining("New follower"),
    expect.stringContaining("Gifted 20 subs"),
  ]);
  const history = within(screen.getByRole("region", { name: "Played" }));
  expect(history.getByRole("listitem").textContent).toContain("Raid with 12 viewers");
});

test("a queue row keeps the name on one line next to a fixed-size icon (#335)", async () => {
  const style = document.createElement("style");
  style.textContent = readFileSync(
    `${import.meta.dirname}/../../../../src/features/panel/widgets/alert-queue/alert-queue.css`,
    "utf8",
  );
  document.head.append(style);
  try {
    await mount(STATE);
    const upcoming = screen.getByRole("region", { name: "Up next (2)" });
    const icon = upcoming.querySelector(".hd-alerts-line svg") as Element;
    expect(getComputedStyle(icon).flexShrink).toBe("0");
    const name = getComputedStyle(upcoming.querySelector(".hd-alerts-user") as Element);
    expect(name.whiteSpace).toBe("nowrap");
    expect(name.overflow).toBe("hidden");
    expect(name.textOverflow).toBe("ellipsis");
  } finally {
    style.remove();
  }
});

test("pause, skip, clear and replay call the core", async () => {
  const core = await mount(STATE);
  fireEvent.click(screen.getByRole("button", { name: "Pause" }));
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  fireEvent.click(screen.getByRole("button", { name: "Clear queue" }));
  fireEvent.click(screen.getByRole("button", { name: "Replay" }));
  await settle();
  expect(posts()).toEqual([
    "POST /api/alerts/pause",
    "POST /api/alerts/skip",
    "POST /api/alerts/clear",
    "POST /api/alerts/replay/a0",
  ]);
  core.frame("alerts", { ...STATE, paused: true, current: undefined });
  expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "Now playing" }).textContent).toContain("Paused");
  expect((screen.getByRole("button", { name: "Skip" }) as HTMLButtonElement).disabled).toBe(true);
});

test("a failed action says so", async () => {
  await mount({ ...STATE, history: [alert("nope", { type: "follow" })] });
  fireEvent.click(screen.getByRole("button", { name: "Replay" }));
  await settle();
  expect(screen.getByText(/Something went wrong/)).toBeTruthy();
});

test("like milestones read as milestones", async () => {
  await mount({
    ...STATE,
    current: {
      ...CURRENT,
      alert: alert("l", { type: "like", platform: "tiktok", amount: 3000 }),
    },
  });
  expect(screen.getByRole("region", { name: "Now playing" }).textContent).toContain(
    "3,000 likes reached",
  );
});

test("the settings live elsewhere: a link opens Alerts & overlays → Alerts (#346, #440)", async () => {
  const open = vi.fn();
  const core = fakeCore();
  const Queue = alertQueue.component;
  render(
    <NavigateContext value={open}>
      <AlertsContext value={core.host.alerts}>
        <Queue instanceId="alerts-1" settings={{}} setSettings={() => {}} />
      </AlertsContext>
    </NavigateContext>,
  );
  await core.open();
  core.frame("alerts", STATE);
  expect(document.querySelector("details")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Alert settings" }));
  expect(open).toHaveBeenCalledWith({ section: "overlays", page: "alerts" });
});

test("no Settings to open (a standalone widget page): no link", async () => {
  await mount(STATE);
  expect(screen.queryByRole("button", { name: "Alert settings" })).toBeNull();
});

test("Spanish", async () => {
  await act(() => setLanguage("es"));
  await mount(STATE);
  expect(screen.getByRole("region", { name: "Reproduciendo" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Pausar" })).toBeTruthy();
});
