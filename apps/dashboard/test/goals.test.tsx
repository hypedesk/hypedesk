// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import type { Goal } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setLanguage } from "../src/i18n.ts";
import { GoalsContext, goals } from "../src/widgets/goals/index.tsx";
import { fakeCore } from "./fake-core.ts";
import { settle } from "./helpers.ts";

const FOLLOWS: Goal = {
  id: "g1",
  title: "Follower goal",
  metric: "follows",
  platforms: [],
  target: 100,
  current: 25,
  active: true,
};
const DIAMONDS: Goal = {
  id: "g2",
  title: "Diamond goal",
  metric: "diamonds",
  platforms: ["tiktok"],
  target: 5000,
  current: 1200,
  active: false,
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
      if (path === "/api/goals/nope") return Response.json({ error: "x" }, { status: 404 });
      if (method === "DELETE") return new Response(null, { status: 204 });
      return Response.json({}, { status: method === "POST" ? 201 : 200 });
    }),
  );
  vi.stubGlobal("confirm", () => true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  void setLanguage("en");
});

const mount = async (list?: Goal[]) => {
  const core = fakeCore();
  const Goals = goals.component;
  render(
    <GoalsContext value={core.host.goals}>
      <Goals instanceId="goals-1" settings={{}} setSettings={() => {}} />
    </GoalsContext>,
  );
  await core.open();
  if (list) core.frame("goals", list);
  return core;
};
const item = (title: string) =>
  within(screen.getByRole("listitem", { name: title }) as HTMLElement);

test("shows a skeleton until the core sends the goals, then an empty state", async () => {
  const core = await mount();
  expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
  core.frame("goals", []);
  expect(screen.queryByRole("status", { name: "Loading…" })).toBeNull();
  expect(screen.getByText(/No goals yet/)).toBeTruthy();
});

test("lists goals with their progress and updates live", async () => {
  const core = await mount([FOLLOWS, DIAMONDS]);
  const f = item("Follower goal");
  expect(f.getByText("25 / 100")).toBeTruthy();
  expect(f.getByText(/Follows · All platforms/)).toBeTruthy();
  expect((f.getByRole("progressbar") as HTMLProgressElement).value).toBe(25);
  const d = item("Diamond goal");
  expect(d.getByText(/TikTok diamonds · TikTok/)).toBeTruthy();
  expect(d.getByText("Paused")).toBeTruthy();
  core.frame("goals", [{ ...FOLLOWS, current: 26 }]);
  expect(item("Follower goal").getByText("26 / 100")).toBeTruthy();
  expect(screen.queryByRole("listitem", { name: "Diamond goal" })).toBeNull();
});

test("creates a goal", async () => {
  await mount([]);
  fireEvent.click(screen.getByRole("button", { name: "New goal" }));
  const add = screen.getByRole("button", { name: "Create goal" }) as HTMLButtonElement;
  expect(add.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Sub goal" } });
  fireEvent.change(screen.getByLabelText("Counts"), { target: { value: "subs" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Twitch" }));
  fireEvent.change(screen.getByLabelText("Target"), { target: { value: "50" } });
  fireEvent.click(add);
  await settle();
  expect(requests.at(-1)).toEqual({
    method: "POST",
    path: "/api/goals",
    body: { title: "Sub goal", metric: "subs", platforms: ["twitch"], target: 50 },
  });
});

test("edits a goal, including its current value", async () => {
  await mount([FOLLOWS]);
  fireEvent.click(item("Follower goal").getByRole("button", { name: "Edit" }));
  expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Follower goal");
  fireEvent.change(screen.getByLabelText("Target"), { target: { value: "200" } });
  fireEvent.change(screen.getByLabelText("Current"), { target: { value: "30" } });
  fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
  await settle();
  expect(requests.at(-1)).toEqual({
    method: "PATCH",
    path: "/api/goals/g1",
    body: { title: "Follower goal", metric: "follows", platforms: [], target: 200, current: 30 },
  });
});

test("toggles and deletes a goal", async () => {
  await mount([FOLLOWS, DIAMONDS]);
  fireEvent.click(item("Follower goal").getByRole("button", { name: "Pause" }));
  fireEvent.click(item("Diamond goal").getByRole("button", { name: "Resume" }));
  fireEvent.click(item("Diamond goal").getByRole("button", { name: "Delete" }));
  await settle();
  expect(requests.map((r) => [r.method, r.path, r.body])).toEqual([
    ["PATCH", "/api/goals/g1", { active: false }],
    ["PATCH", "/api/goals/g2", { active: true }],
    ["DELETE", "/api/goals/g2", undefined],
  ]);
});

test("a failed action says so", async () => {
  await mount([{ ...FOLLOWS, id: "nope" }]);
  fireEvent.click(item("Follower goal").getByRole("button", { name: "Pause" }));
  await settle();
  expect(screen.getByText(/Something went wrong/)).toBeTruthy();
});

test("Spanish", async () => {
  await act(() => setLanguage("es"));
  await mount([FOLLOWS]);
  expect(item("Follower goal").getByText(/Seguidores · Todas las plataformas/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Nueva meta" })).toBeTruthy();
});
