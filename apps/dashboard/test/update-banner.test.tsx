// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import "../src/i18n.ts";
import { UpdateBanner } from "../src/UpdateBanner.tsx";
import { settle } from "./helpers.ts";

const BASE = "http://127.0.0.1:4848";
const NOTES = "https://github.com/hypedesk/hypedesk/releases/tag/v0.1.0-alpha.2";
const AVAILABLE = { status: "available", version: "0.1.0-alpha.2", notesUrl: NOTES };

/** A core whose /api/update answers `state` (or fails while `down`). */
function fakeCore(state: object | null) {
  const core = { state, down: false, calls: [] as string[] };
  const fetch = async (url: string, init?: RequestInit) => {
    core.calls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
    if (core.down) throw new TypeError("fetch failed");
    if (!core.state) return new Response("Not Found", { status: 404 });
    if (init?.method === "POST") {
      core.state = { ...AVAILABLE, status: "downloading" };
      return new Response(null, { status: 202 });
    }
    return Response.json(core.state);
  };
  return { core, fetch: fetch as typeof globalThis.fetch };
}
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

test("nothing without an updater (dev mode: 404) or an update", async () => {
  for (const state of [null, { status: "none" }]) {
    const { fetch } = fakeCore(state);
    const { container, unmount } = render(<UpdateBanner base={BASE} fetch={fetch} />);
    await settle();
    expect(container.textContent).toBe("");
    unmount();
  }
});

test("offers the new version with its notes; Later hides it", async () => {
  const { fetch } = fakeCore(AVAILABLE);
  render(<UpdateBanner base={BASE} fetch={fetch} />);
  await settle();
  expect(screen.getByRole("status").textContent).toContain("Version 0.1.0-alpha.2 available");
  expect(screen.getByRole("link", { name: "What's new" }).getAttribute("href")).toBe(NOTES);
  fireEvent.click(screen.getByRole("button", { name: "Later" }));
  expect(screen.queryByRole("status")).toBeNull();
});

test("Install downloads, waits for the restart and reloads the page", async () => {
  vi.useFakeTimers();
  try {
    const { core, fetch } = fakeCore(AVAILABLE);
    const reload = vi.fn();
    render(<UpdateBanner base={BASE} fetch={fetch} reload={reload} pollMs={1000} />);
    await tick(0);
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await tick(0);
    expect(core.calls).toContain("POST /api/update/install");
    expect(screen.getByRole("status").textContent).toContain("Downloading version 0.1.0-alpha.2");
    core.down = true; // the core stopped for the installer
    await tick(1000);
    expect(screen.getByRole("status").textContent).toContain("Installing");
    expect(reload).not.toHaveBeenCalled();
    core.down = false;
    core.state = { status: "none" }; // the new version is up
    await tick(1000);
    expect(reload).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

test("shows a failed install as a translated error", async () => {
  vi.useFakeTimers();
  try {
    const { core, fetch } = fakeCore(AVAILABLE);
    render(<UpdateBanner base={BASE} fetch={fetch} pollMs={1000} />);
    await tick(0);
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await tick(0);
    core.state = { ...AVAILABLE, status: "error", error: { code: "update.badSignature" } };
    await tick(1000);
    expect(screen.getByRole("alert").textContent).toContain("signature does not match");
    expect(screen.getByRole("button", { name: "Install" })).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});
