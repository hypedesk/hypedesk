// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Alert queue settings, now a page in Settings → Overlays → Alerts (#346).
import type { AlertConfig } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AlertSettings } from "../../../src/features/overlays/AlertSettings.tsx";
import { setLanguage } from "../../../src/lib/i18n.ts";
import { settle } from "../../support/helpers.ts";

const CONFIG: AlertConfig = {
  types: { twitch: ["follow", "cheer"], kick: [], tiktok: ["follow"], youtube: [], donations: [] },
  minDiamonds: 0,
  likeMilestone: 1000,
  durationMs: 6000,
  mergeMs: 3000,
};

let requests: { method: string; path: string; body?: unknown }[];
let configResponse: () => Response;
beforeEach(() => {
  requests = [];
  configResponse = () => Response.json(CONFIG);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(url, "http://127.0.0.1").pathname;
      const method = init?.method ?? "GET";
      requests.push({ method, path, body: init?.body && JSON.parse(String(init.body)) });
      if (path === "/api/alerts/config" && method === "GET") return configResponse();
      return new Response(null, { status: 204 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  void setLanguage("en");
});

test("a skeleton while the core answers", () => {
  render(<AlertSettings />);
  expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
});

test("per-platform types and numbers, saved to the core", async () => {
  render(<AlertSettings />);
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

test("only what a platform can send gets a checkbox (#527)", async () => {
  render(<AlertSettings />);
  await settle();
  expect(screen.queryByRole("checkbox", { name: "Twitch: TikTok gift" })).toBeNull();
  expect(screen.getAllByRole("checkbox", { name: /: Follow$/ })).toHaveLength(3);
  // Every event type has a platform that sends it.
  for (const row of screen.getAllByRole("row").slice(1))
    expect(within(row).getAllByRole("checkbox").length).toBeGreaterThan(0);
});

test("the core does not answer: says so", async () => {
  configResponse = () => new Response("{}", { status: 500 });
  render(<AlertSettings />);
  await settle();
  expect(screen.getByRole("alert").textContent).toBe(
    "Could not load the alert settings. Is the core running?",
  );
});

test("Spanish", async () => {
  await act(() => setLanguage("es"));
  render(<AlertSettings />);
  await settle();
  expect(screen.getByRole("button", { name: "Guardar ajustes de alertas" })).toBeTruthy();
});
