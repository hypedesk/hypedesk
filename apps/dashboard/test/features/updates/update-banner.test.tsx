// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { UpdateBanner as Banner } from "../../../src/features/updates/UpdateBanner.tsx";
import { UpdateProvider } from "../../../src/features/updates/update-state.tsx";
import { i18n } from "../../../src/lib/i18n.ts";
import { settle, withCore } from "../../support/helpers.ts";

const BASE = "http://127.0.0.1:4848";
const NOTES = "https://github.com/hypedesk/hypedesk/releases/tag/v0.1.0-alpha.2";
const MB = 1024 * 1024;
const OFFER = {
  current: "0.1.0-alpha.1",
  version: "0.1.0-alpha.2",
  notesUrl: NOTES,
  notes: "- Faster startup\n- Fixes the chat overlay",
  size: 48 * MB,
};
const AVAILABLE = { status: "available", ...OFFER };
const downloading = (step: string, received = 0) => ({
  status: "downloading",
  step,
  received,
  total: OFFER.size,
  ...OFFER,
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** A core whose /api/update answers `state` (or fails while `down`). */
function fakeCore(state: object | null) {
  const core = {
    state,
    /** What POST /check finds. */
    check: state,
    down: false,
    refuse: false,
    postDown: false,
    calls: [] as string[],
  };
  const fetch = async (url: string, init?: RequestInit) => {
    core.calls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
    if (core.down) throw new TypeError("fetch failed");
    if (!core.state) return new Response("Not Found", { status: 404 });
    if (init?.method === "POST") {
      if (core.postDown) throw new TypeError("fetch failed");
      // The core's write guard (api/index.ts): non-GET requests must be JSON.
      if (!new Headers(init.headers).get("content-type")?.startsWith("application/json"))
        return Response.json({ error: "json_required" }, { status: 415 });
      if (core.refuse) return Response.json({ error: "update.none" }, { status: 409 });
      if (url.endsWith("/dismiss")) return new Response(null, { status: 204 });
      if (url.endsWith("/check")) {
        core.state = core.check;
        return Response.json(core.state);
      }
      core.state = downloading("download");
      return new Response(null, { status: 202 });
    }
    return Response.json(core.state);
  };
  return { core, fetch: fetch as typeof globalThis.fetch };
}
/** The banner under the app's one update state (#455), reading `fetch`. */
function UpdateBanner(props: Parameters<typeof Banner>[0]) {
  return (
    <UpdateProvider>
      <Banner {...props} />
    </UpdateProvider>
  );
}
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const dialog = () => screen.getByRole("dialog");

test("nothing without an updater (dev mode: 404) or an update", async () => {
  for (const state of [null, { status: "none", current: OFFER.current }]) {
    const { fetch } = fakeCore(state);
    const { container, unmount } = render(<UpdateBanner />, withCore(fetch, BASE));
    await settle();
    expect(container.textContent).toBe("");
    unmount();
  }
});

test("offers the new version; Later hides it", async () => {
  const { fetch } = fakeCore(AVAILABLE);
  render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  expect(screen.getByRole("status").textContent).toContain("Version 0.1.0-alpha.2 available");
  fireEvent.click(screen.getByRole("button", { name: "Later" }));
  expect(screen.queryByRole("status")).toBeNull();
});

test("the banner is a styled region with the version, a What's new link and both actions (#351)", async () => {
  const { core, fetch } = fakeCore(AVAILABLE);
  render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  const banner = screen.getByRole("region", { name: "HypeDesk update" });
  expect(banner.className).toBe("hd-update");
  const b = within(banner);
  expect(b.getByText("0.1.0-alpha.2").tagName).toBe("STRONG");
  const link = b.getByRole("link", { name: "What's new" });
  expect(link.getAttribute("href")).toBe(NOTES);
  expect(link.getAttribute("target")).toBe("_blank");
  expect(b.getByRole("button", { name: "Install" })).toBeTruthy();
  fireEvent.click(b.getByRole("button", { name: "Later" }));
  expect(screen.queryByRole("region")).toBeNull();
  expect(core.calls).not.toContain("POST /api/update/install");
});

test("Install opens a dialog with the notes and the steps; Not now closes it", async () => {
  const { core, fetch } = fakeCore(AVAILABLE);
  render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Install" }));
  const d = within(dialog());
  expect(d.getByRole("heading", { name: "Update to 0.1.0-alpha.2" })).toBeTruthy();
  expect(d.getByText(/Faster startup/).textContent).toContain("Fixes the chat overlay");
  expect(d.getByRole("link", { name: "Full notes on GitHub" }).getAttribute("href")).toBe(NOTES);
  expect(d.getAllByRole("listitem")).toHaveLength(4);
  expect(core.calls).not.toContain("POST /api/update/install");
  fireEvent.click(d.getByRole("button", { name: "Not now" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the install dialog moves focus inside and keeps it there (#475)", async () => {
  const { fetch } = fakeCore(AVAILABLE);
  render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Install" }));
  const d = within(dialog());
  const notes = d.getByRole("link", { name: "Full notes on GitHub" });
  expect(document.activeElement).toBe(notes);
  const notNow = d.getByRole("button", { name: "Not now" });
  notNow.focus();
  fireEvent.keyDown(notNow, { key: "Tab" });
  expect(document.activeElement).toBe(notes);
  fireEvent.keyDown(notes, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(notNow);
});

test("Install now shows the stepper; progress and steps advance; reload at the end", async () => {
  vi.useFakeTimers();
  try {
    const { core, fetch } = fakeCore(AVAILABLE);
    const reload = vi.fn();
    render(<UpdateBanner reload={reload} pollMs={1000} />, withCore(fetch, BASE));
    await tick(0);
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Install now" }));
    await tick(0);
    expect(core.calls).toContain("POST /api/update/install");
    const step = () => dialog().querySelector("[aria-current=step]")?.textContent ?? "";
    expect(step()).toContain("1. Download");
    expect(step()).toContain("0.0 of 48.0 MB");

    core.state = downloading("download", 12.3 * MB);
    await tick(1000);
    expect(step()).toContain("12.3 of 48.0 MB");
    expect(within(dialog()).getByRole("progressbar")).toBeTruthy();

    core.state = downloading("verify", OFFER.size);
    await tick(1000);
    expect(step()).toContain("2. Verify signature");
    expect(dialog().textContent).toContain("✓ 1. Download");

    core.state = downloading("launch", OFFER.size);
    await tick(1000);
    expect(step()).toContain("HypeDesk closes and the installer runs in the background");

    core.down = true; // the core stopped for the installer
    await tick(1000);
    expect(step()).toContain("4. Restart");
    expect(step()).toContain("reloads by itself");
    expect(reload).not.toHaveBeenCalled();
    core.down = false;
    core.state = { status: "none", current: OFFER.version }; // the new version is up
    await tick(1000);
    expect(reload).toHaveBeenCalledOnce();
    expect(localStorage.getItem("hypedesk.updatedTo")).toBe(OFFER.version);
  } finally {
    vi.useRealTimers();
  }
});

test("the download size uses the UI language's decimal separator (#517)", async () => {
  const { fetch } = fakeCore(downloading("download", 12.3 * MB));
  await act(() => i18n.changeLanguage("es"));
  try {
    render(<UpdateBanner />, withCore(fetch, BASE));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Detalles" }));
    expect(dialog().textContent).toContain("12,3 de 48,0 MB");
  } finally {
    await act(() => i18n.changeLanguage("en"));
  }
});

test("Hide closes the dialog; the banner shows the progress and reopens it", async () => {
  const { fetch } = fakeCore(downloading("download", 24 * MB));
  render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  expect(screen.getByRole("status").textContent).toBe("Updating… 50%");
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  fireEvent.click(within(dialog()).getByRole("button", { name: "Hide" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("Updating…");
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  expect(dialog()).toBeTruthy();
});

test("shows a failed install in the dialog and retries", async () => {
  const { core, fetch } = fakeCore({
    status: "error",
    ...OFFER,
    error: { code: "update.badSignature" },
  });
  render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  expect(within(dialog()).getByRole("alert").textContent).toContain("signature does not match");
  fireEvent.click(within(dialog()).getByRole("button", { name: "Try again" }));
  await settle();
  expect(core.calls).toContain("POST /api/update/install");
  expect(within(dialog()).queryByRole("alert")).toBeNull();
});

test("after the restart, confirms the version once and clears the flag", async () => {
  localStorage.setItem("hypedesk.updatedTo", OFFER.version);
  const { fetch } = fakeCore({ status: "none", current: OFFER.version });
  render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  expect(screen.getByRole("status").textContent).toContain("HypeDesk updated to 0.1.0-alpha.2");
  expect(screen.getByRole("link", { name: "What's new" }).getAttribute("href")).toBe(NOTES);
  expect(localStorage.getItem("hypedesk.updatedTo")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("status")).toBeNull();
});

test("no notice when the stored version is not the running one", async () => {
  localStorage.setItem("hypedesk.updatedTo", "9.9.9");
  const { fetch } = fakeCore({ status: "none", current: OFFER.version });
  const { container } = render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  expect(container.textContent).toBe("");
});

test("Install now starts the install once", async () => {
  const { core, fetch } = fakeCore(AVAILABLE);
  render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Install" }));
  const now = within(dialog()).getByRole("button", { name: "Install now" }) as HTMLButtonElement;
  fireEvent.click(now);
  // The dialog flips to the progress view, so the click is not repeatable.
  expect(screen.queryByRole("button", { name: "Install now" })).toBeNull();
  await settle();
  expect(core.calls).toEqual(["GET /api/update", "POST /api/update/install"]);
});

test("a refused install shows the reason in the dialog instead of the notes again", async () => {
  const { core, fetch } = fakeCore(AVAILABLE);
  core.refuse = true;
  render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Install" }));
  fireEvent.click(within(dialog()).getByRole("button", { name: "Install now" }));
  await settle();
  expect(within(dialog()).getByRole("alert").textContent).toContain("no update to install");
});

const startInstall = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Install" }));
  fireEvent.click(within(dialog()).getByRole("button", { name: "Install now" }));
  await tick(0);
};

test("a refused install while the core is already installing (another tab) shows its progress", async () => {
  vi.useFakeTimers();
  try {
    const { core, fetch } = fakeCore(AVAILABLE);
    render(<UpdateBanner pollMs={1000} />, withCore(fetch, BASE));
    await tick(0);
    core.state = downloading("download", 12.3 * MB);
    core.refuse = true; // 409: the other tab's install is running
    await startInstall();
    expect(within(dialog()).queryByRole("alert")).toBeNull();
    expect(dialog().querySelector("[aria-current=step]")?.textContent).toContain("12.3 of 48.0 MB");
  } finally {
    vi.useRealTimers();
  }
});

test("a network error on Install shows the reason without taking the core for restarting", async () => {
  vi.useFakeTimers();
  try {
    const { core, fetch } = fakeCore(AVAILABLE);
    render(<UpdateBanner pollMs={1000} />, withCore(fetch, BASE));
    await tick(0);
    core.postDown = true;
    await startInstall();
    expect(within(dialog()).getByRole("alert").textContent).toContain("Could not download");
    expect(within(dialog()).getByRole("button", { name: "Try again" })).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test("a shown failure is re-checked: the core's state replaces it", async () => {
  vi.useFakeTimers();
  try {
    const { core, fetch } = fakeCore(AVAILABLE);
    render(<UpdateBanner pollMs={1000} />, withCore(fetch, BASE));
    await tick(0);
    core.postDown = true;
    await startInstall();
    expect(within(dialog()).getByRole("alert")).toBeTruthy();
    core.state = downloading("verify", OFFER.size); // started meanwhile, e.g. from another tab
    await tick(1000);
    expect(within(dialog()).queryByRole("alert")).toBeNull();
    expect(dialog().querySelector("[aria-current=step]")?.textContent).toContain("2. Verify");
  } finally {
    vi.useRealTimers();
  }
});

test("a failed setup shows its translated reason; Dismiss tells the core to forget it (#291)", async () => {
  const failed = {
    version: "0.1.0-alpha.2",
    at: "2026-12-09T10:00:00",
    error: { code: "update.webViewMissing", params: { version: "0.1.0-alpha.2" } },
  };
  const { core, fetch } = fakeCore({ status: "none", current: OFFER.current, failed });
  render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  expect(screen.getByRole("alert").textContent).toContain(
    "The update to 0.1.0-alpha.2 was not installed: it needs the Microsoft Edge WebView2 Runtime",
  );
  core.state = { status: "none", current: OFFER.current };
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  await settle();
  expect(core.calls).toContain("POST /api/update/dismiss");
  expect(screen.queryByRole("alert")).toBeNull();
});

test("reads the state once, waiting for the core's check at startup; no polling (#455)", async () => {
  vi.useFakeTimers();
  try {
    const { core, fetch } = fakeCore(AVAILABLE);
    const urls: string[] = [];
    const spy = ((url: string, init?: RequestInit) => {
      urls.push(url);
      return fetch(url, init);
    }) as typeof globalThis.fetch;
    render(<UpdateBanner />, withCore(spy, BASE));
    await tick(0);
    expect(urls).toEqual([`${BASE}/api/update?wait=1`]);
    expect(screen.getByRole("region", { name: "HypeDesk update" })).toBeTruthy();
    await tick(3 * 60 * 60 * 1000);
    expect(core.calls).toEqual(["GET /api/update"]);
  } finally {
    vi.useRealTimers();
  }
});

test("showing the app again asks the core to check, and shows what it found (#455)", async () => {
  const { core, fetch } = fakeCore({ status: "none", current: OFFER.current });
  render(<UpdateBanner />, withCore(fetch, BASE));
  await settle();
  expect(screen.queryByRole("region", { name: "HypeDesk update" })).toBeNull();
  core.check = AVAILABLE;
  document.dispatchEvent(new Event("visibilitychange"));
  expect(await screen.findByRole("region", { name: "HypeDesk update" })).toBeTruthy();
  expect(core.calls).toContain("POST /api/update/check");
});
