// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Settings → Advanced → About / Updates (#452): the running version, the last check, Check for
// updates, and the indicator on Settings in the rail and the bottom bar.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { i18n } from "../src/i18n.ts";
import { Rail } from "../src/Rail.tsx";
import { appSections } from "../src/sections.tsx";
import { UpdatesPage, useUpdateAvailable } from "../src/UpdatesPage.tsx";
import { fakeThemes } from "./fake-themes.ts";

const BASE = "http://127.0.0.1:4848";
const AT = Date.UTC(2026, 11, 14, 8, 30);
const OFFER = {
  current: "0.1.0-alpha.14",
  version: "0.1.0-alpha.15",
  notesUrl: "https://github.com/hypedesk/hypedesk/releases/tag/v0.1.0-alpha.15",
  notes: "",
  size: 1,
};

afterEach(() => {
  cleanup();
  history.replaceState(null, "", "/");
});

/** A core: /api/health always; /api/update answers `state`, or 404 without an updater. */
function fakeCore(state: object | null, checked: object = state ?? {}) {
  const calls: string[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    calls.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/api/health") return Response.json({ app: "hypedesk", version: OFFER.current });
    if (!state) return new Response("Not Found", { status: 404 });
    if (path === "/api/update/check") {
      // The core's write guard: writes are JSON.
      if (new Headers(init?.headers).get("content-type") !== "application/json")
        return new Response(null, { status: 415 });
      state = checked;
    }
    return Response.json(state);
  });
  return { calls, fetch: fetch as unknown as typeof globalThis.fetch };
}

const page = (core: ReturnType<typeof fakeCore>) =>
  render(<UpdatesPage base={BASE} fetch={core.fetch} />);

test("shows the running version, when the last check ran and that it is up to date", async () => {
  page(fakeCore({ status: "none", current: OFFER.current, checkedAt: AT }));
  expect(await screen.findByText("HypeDesk 0.1.0-alpha.14")).toBeTruthy();
  const when = new Date(AT).toLocaleString("en");
  expect(await screen.findByText(`Last checked: ${when}`)).toBeTruthy();
  expect(screen.getByText("HypeDesk is up to date.")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("Check for updates asks the core (JSON), then offers the update with Install", async () => {
  const core = fakeCore(
    { status: "none", current: OFFER.current },
    { status: "available", ...OFFER, checkedAt: AT },
  );
  page(core);
  expect(await screen.findByText("Not checked yet")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
  expect(await screen.findByRole("button", { name: "Install" })).toBeTruthy();
  expect(core.calls).toContain("POST /api/update/check");
  expect(screen.queryByText("HypeDesk is up to date.")).toBeNull();
  // On this page the offer stays: no Later.
  expect(screen.queryByRole("button", { name: "Later" })).toBeNull();
});

test("a failed check shows the translated reason", async () => {
  const failed = { code: "update.rateLimited" };
  page(
    fakeCore(
      { status: "none", current: OFFER.current },
      { status: "none", current: OFFER.current, checkedAt: AT, checkError: failed },
    ),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Check for updates" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/GitHub is limiting/);
  await i18n.changeLanguage("es");
  expect((await screen.findByRole("alert")).textContent).toMatch(/GitHub/);
  expect(screen.getByRole("button", { name: "Buscar actualizaciones" })).toBeTruthy();
  await i18n.changeLanguage("en");
});

test("a core that does not answer the check is an error too", async () => {
  const core = fakeCore({ status: "none", current: OFFER.current });
  page({
    ...core,
    fetch: (async (url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? Promise.reject(new TypeError("fetch failed"))
        : core.fetch(url, init)) as typeof fetch,
  });
  fireEvent.click(await screen.findByRole("button", { name: "Check for updates" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/Could not check for updates/);
});

test("without an updater (dev, macOS) it shows the version and where to get updates", async () => {
  page(fakeCore(null));
  expect(await screen.findByText("HypeDesk 0.1.0-alpha.14")).toBeTruthy();
  expect(await screen.findByText(/installed HypeDesk app on Windows/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Check for updates" })).toBeNull();
});

test("re-reads the state: a check the core finishes later shows within seconds (#455)", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    // At startup the core has not checked yet: "none" without checkedAt.
    let state: object = { status: "none", current: OFFER.current };
    const http = (async () => Response.json(state)) as unknown as typeof fetch;
    render(<UpdatesPage base={BASE} fetch={http} />);
    expect(await screen.findByText("Not checked yet")).toBeTruthy();
    state = { status: "none", current: OFFER.current, checkedAt: AT };
    await vi.advanceTimersByTimeAsync(5000);
    expect(await screen.findByText("HypeDesk is up to date.")).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test("useUpdateAvailable: true while the core offers an update, re-read after a check", async () => {
  let state: object = { status: "none", current: OFFER.current };
  const http = (async () => Response.json(state)) as unknown as typeof fetch;
  render(<Probe http={http} />);
  expect(await screen.findByText("no")).toBeTruthy();
  state = { status: "available", ...OFFER };
  // What the page dispatches after Check for updates.
  dispatchEvent(new Event("hypedesk:update-checked"));
  expect(await screen.findByText("yes")).toBeTruthy();
});

function Probe({ http }: { http: typeof fetch }) {
  return <span>{useUpdateAvailable(BASE, http) ? "yes" : "no"}</span>;
}

const sections = () =>
  appSections({
    t: i18n.t.bind(i18n),
    themes: fakeThemes().themes,
    viewerMode: "platforms",
    setViewerMode: () => {},
    openShortcutHelp: () => {},
    rerunSetup: () => {},
  });

test("the page is Settings → Advanced → About / Updates", () => {
  const settings = sections().find((s) => s.id === "settings");
  const advanced = settings?.groups.find((g) => g.label === "Advanced");
  expect(advanced?.pages.map((p) => [p.id, p.label]).at(-1)).toEqual(["about", "About / Updates"]);
});

test.each([false, true])(
  "an available update puts a dot on Settings that leads to the Updates page (bottom: %s)",
  async (bottom) => {
    history.replaceState(null, "", "/?view=dock");
    const onNavigate = vi.fn();
    const { rerender } = render(
      <Rail sections={sections()} current="panel" onNavigate={onNavigate} bottom={bottom} />,
    );
    const nav = screen.getByRole("navigation");
    expect(
      within(nav).getByRole("link", { name: "Settings" }).querySelector(".hd-rail-dot"),
    ).toBeNull();
    rerender(
      <Rail
        sections={sections()}
        current="panel"
        onNavigate={onNavigate}
        bottom={bottom}
        updateAvailable
      />,
    );
    const link = within(nav).getByRole("link", { name: "Settings, update available" });
    expect(link.querySelector(".hd-rail-dot")).toBeTruthy();
    expect(link.getAttribute("href")).toBe("/settings/about?view=dock");
    fireEvent.click(link);
    await waitFor(() =>
      expect(onNavigate).toHaveBeenCalledWith({ section: "settings", page: "about" }),
    );
  },
);
