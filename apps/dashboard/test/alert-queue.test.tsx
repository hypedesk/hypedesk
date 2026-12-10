// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import type { AlertConfig, AlertState, StreamEvent } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setLanguage } from "../src/i18n.ts";
import { AlertsContext, alertQueue } from "../src/widgets/alert-queue/index.tsx";
import { fakeCore } from "./fake-core.ts";
import { settle } from "./helpers.ts";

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
const CONFIG: AlertConfig = {
  types: { twitch: ["follow", "cheer"], kick: [], tiktok: ["follow"], youtube: [], donations: [] },
  minDiamonds: 0,
  likeMilestone: 1000,
  durationMs: 6000,
  mergeMs: 3000,
};

const PACKS = {
  dir: "C:\\Users\\me\\AppData\\Roaming\\HypeDesk\\assets",
  active: "example",
  packs: [
    { id: "broken", error: "name: expected string" },
    {
      id: "example",
      pack: {
        name: "Example",
        alerts: [
          { type: "follow" },
          { type: "tiktokGift", platform: "tiktok", minAmount: 100, maxAmount: 999 },
        ],
      },
    },
  ],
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
      if (path === "/api/alerts/config" && method === "GET") return Response.json(CONFIG);
      if (path === "/api/packs" && method === "GET") return Response.json(PACKS);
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

test("alert settings: per-platform types and numbers, saved to the core", async () => {
  await mount(STATE);
  fireEvent.click(screen.getByText("Alert settings"));
  await settle();
  const twitchFollow = screen.getByRole("checkbox", { name: "Twitch: Follow" }) as HTMLInputElement;
  const tiktokFollow = screen.getByRole("checkbox", { name: "TikTok: Follow" }) as HTMLInputElement;
  expect(twitchFollow.checked).toBe(true);
  fireEvent.click(twitchFollow);
  expect(tiktokFollow.checked).toBe(true);
  fireEvent.change(screen.getByLabelText("Minimum TikTok diamonds"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("Like milestone"), { target: { value: "500" } });
  fireEvent.change(screen.getByLabelText("Seconds on screen"), { target: { value: "8" } });
  fireEvent.change(screen.getByLabelText("Gift bomb merge window (seconds)"), {
    target: { value: "2" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save alert settings" }));
  await settle();
  const put = requests.find((r) => r.method === "PUT");
  expect(put?.path).toBe("/api/alerts/config");
  expect(put?.body).toEqual({
    ...CONFIG,
    types: { ...CONFIG.types, twitch: ["cheer"] },
    minDiamonds: 10,
    likeMilestone: 500,
    durationMs: 8000,
    mergeMs: 2000,
  });
});

test("Spanish", async () => {
  await act(() => setLanguage("es"));
  await mount(STATE);
  expect(screen.getByRole("region", { name: "Reproduciendo" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Pausar" })).toBeTruthy();
});

test("asset packs: lists packs, tests each template per canvas, selects the active pack", async () => {
  await mount(STATE);
  fireEvent.click(screen.getByText("Alert settings"));
  await settle();
  expect(screen.getByText(/AppData\\Roaming\\HypeDesk\\assets/)).toBeTruthy();
  expect(screen.getByText(/broken: name: expected string/)).toBeTruthy();
  const select = screen.getByLabelText("Active pack") as HTMLSelectElement;
  expect(select.value).toBe("example");
  fireEvent.click(
    screen.getByRole("button", { name: "Test TikTok gift · TikTok · 100–999 on 9:16" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Test Follow on 16:9" }));
  await settle();
  const tests = requests.filter((r) => r.path === "/api/alerts/test").map((r) => r.body);
  expect(tests).toEqual([
    { type: "tiktokGift", platform: "tiktok", amount: 100, canvas: "v" },
    { type: "follow", platform: "twitch", amount: 1, canvas: "h" },
  ]);
  fireEvent.change(select, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Use pack" }));
  await settle();
  expect(requests.find((r) => r.path === "/api/packs/active")).toEqual({
    method: "PUT",
    path: "/api/packs/active",
    body: { id: null },
  });
});
