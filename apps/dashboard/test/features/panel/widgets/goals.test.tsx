// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import type { Goal } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { GoalsContext, goals } from "../../../../src/features/panel/widgets/goals/index.tsx";
import { setLanguage } from "../../../../src/lib/i18n.ts";
import { fakeCore } from "../../../support/fake-core.ts";
import { settle } from "../../../support/helpers.ts";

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
      // The core's CSRF guard (#274): any non-GET without a JSON content-type is refused (#445).
      const type = new Headers(init?.headers).get("content-type");
      if (method !== "GET" && !type?.startsWith("application/json"))
        return Response.json({ error: "json_required" }, { status: 415 });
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
/** Opens the goal's "⋯" menu and returns the item to query its actions. */
const actions = (title: string) => {
  fireEvent.click(item(title).getByRole("button", { name: `Actions for ${title}` }));
  return item(title);
};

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

test("a completed goal is marked and styled as done", async () => {
  await mount([{ ...FOLLOWS, current: 104 }, DIAMONDS]);
  const done = screen.getByRole("listitem", { name: "Follower goal" });
  expect(done.classList.contains("hd-goals-done")).toBe(true);
  expect(within(done).getByText("Completed")).toBeTruthy();
  const open = screen.getByRole("listitem", { name: "Diamond goal" });
  expect(open.classList.contains("hd-goals-done")).toBe(false);
  expect(within(open).queryByText("Completed")).toBeNull();
});

test("New goal is a small header button and hides while the form is open", async () => {
  await mount([FOLLOWS]);
  const add = screen.getByRole("button", { name: "New goal" });
  expect(add.closest(".hd-goals-header")).toBeTruthy();
  fireEvent.click(add);
  expect(screen.queryByRole("button", { name: "New goal" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("button", { name: "New goal" })).toBeTruthy();
});

test("creates a goal", async () => {
  await mount([]);
  fireEvent.click(screen.getByRole("button", { name: "New goal" }));
  const add = screen.getByRole("button", { name: "Create goal" }) as HTMLButtonElement;
  expect(add.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Sub goal" } });
  fireEvent.change(screen.getByLabelText("What counts"), { target: { value: "subs" } });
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

test("the form lists streaming platforms only, not Donations", async () => {
  await mount([]);
  fireEvent.click(screen.getByRole("button", { name: "New goal" }));
  const boxes = screen.getAllByRole("checkbox").map((b) => b.closest("label")?.textContent);
  expect(boxes).toEqual(["Twitch", "Kick", "TikTok", "YouTube"]);
});

test("editing keeps a Donations filter saved before it was hidden", async () => {
  await mount([{ ...FOLLOWS, metric: "donations", platforms: ["donations"] }]);
  actions("Follower goal").getByRole("button", { name: "Edit" }).click();
  await settle();
  fireEvent.click(screen.getByRole("checkbox", { name: "YouTube" }));
  fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
  await settle();
  expect((requests.at(-1)?.body as { platforms?: string[] } | undefined)?.platforms).toEqual([
    "youtube",
    "donations",
  ]);
});

test("edits a goal, including its current value", async () => {
  await mount([FOLLOWS]);
  fireEvent.click(actions("Follower goal").getByRole("button", { name: "Edit" }));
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

test("saving without touching Current does not send it, so new progress is kept (#513)", async () => {
  await mount([FOLLOWS]);
  fireEvent.click(actions("Follower goal").getByRole("button", { name: "Edit" }));
  fireEvent.change(screen.getByLabelText("Target"), { target: { value: "200" } });
  fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
  await settle();
  expect(requests.at(-1)?.body).toEqual({
    title: "Follower goal",
    metric: "follows",
    platforms: [],
    target: 200,
  });
});

test("toggles and deletes a goal from its actions menu", async () => {
  await mount([FOLLOWS, DIAMONDS]);
  expect(item("Follower goal").queryByRole("button", { name: "Pause" })).toBeNull();
  fireEvent.click(actions("Follower goal").getByRole("button", { name: "Pause" }));
  fireEvent.click(actions("Diamond goal").getByRole("button", { name: "Resume" }));
  const del = item("Diamond goal").getByRole("button", { name: "Delete" });
  expect(del.classList.contains("hd-danger")).toBe(true);
  fireEvent.click(del);
  await settle();
  expect(requests.map((r) => [r.method, r.path, r.body])).toEqual([
    ["PATCH", "/api/goals/g1", { active: false }],
    ["PATCH", "/api/goals/g2", { active: true }],
    ["DELETE", "/api/goals/g2", undefined],
  ]);
  // Every action succeeded: no button shows an error (#445).
  expect(document.querySelector(".hd-action-error")).toBeNull();
});

test("Delete asks first; cancelling sends nothing and says nothing", async () => {
  const ask = vi.fn(() => false);
  vi.stubGlobal("confirm", ask);
  await mount([FOLLOWS]);
  fireEvent.click(actions("Follower goal").getByRole("button", { name: "Delete" }));
  await settle();
  expect(ask).toHaveBeenCalledWith('Delete the goal "Follower goal"? Its progress is lost.');
  expect(requests.filter((r) => r.method !== "GET")).toEqual([]);
  expect(screen.queryByText(/Done/)).toBeNull();
});

test("Escape closes the actions menu and returns focus to its button", async () => {
  await mount([FOLLOWS]);
  const menu = actions("Follower goal");
  fireEvent.keyDown(menu.getByRole("button", { name: "Pause" }), { key: "Escape" });
  expect(menu.queryByRole("button", { name: "Pause" })).toBeNull();
  expect(document.activeElement).toBe(
    menu.getByRole("button", { name: "Actions for Follower goal" }),
  );
});

test("a failed action says so", async () => {
  await mount([{ ...FOLLOWS, id: "nope" }]);
  fireEvent.click(actions("Follower goal").getByRole("button", { name: "Pause" }));
  await settle();
  expect(screen.getByText(/Something went wrong/)).toBeTruthy();
});

test("Spanish", async () => {
  await act(() => setLanguage("es"));
  await mount([FOLLOWS]);
  expect(item("Follower goal").getByText(/Seguidores · Todas las plataformas/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Nueva meta" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Acciones de Follower goal" }));
  expect(screen.getByRole("button", { name: "Pausar" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Nueva meta" }));
  expect(screen.getByLabelText("Qué cuenta")).toBeTruthy();
});

test("Spanish: a completed goal says so", async () => {
  await act(() => setLanguage("es"));
  await mount([{ ...FOLLOWS, current: 100 }]);
  expect(item("Follower goal").getByText("Cumplida")).toBeTruthy();
});
