// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import type { AlertState, StreamEvent } from "@hypedesk/widget-sdk";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  AlertsContext,
  alertQueue,
} from "../../../../src/features/panel/widgets/alert-queue/index.tsx";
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
  expect((screen.getByRole("button", { name: "Skip" }) as HTMLButtonElement).disabled).toBe(true);
});

test("a failed action says so", async () => {
  await mount({ ...STATE, history: [alert("nope", { type: "follow" })] });
  fireEvent.click(screen.getByRole("button", { name: "Replay" }));
  await settle();
  expect(screen.getByText(/Something went wrong/)).toBeTruthy();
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
  fireEvent.click(screen.getByRole("button", { name: "Alert settings" }));
  expect(open).toHaveBeenCalledWith({ section: "overlays", page: "alerts" });
});
