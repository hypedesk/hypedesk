// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { BridgePack } from "../../../src/features/connections/BridgePack.tsx";
import "../../../src/lib/i18n.ts";
import { settle, stubClipboard } from "../../support/helpers.ts";

const BASE = "http://127.0.0.1:4848";
const NO_BRIDGE = { code: "streamerbot.noBridge", params: { action: "HypeDesk Bridge" } };
const INSTALLED = { code: "streamerbot.bridgeInstalled", params: { action: "HypeDesk Bridge" } };

function fakeApi() {
  const state = { installed: false, calls: [] as string[] };
  const fetch = async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    state.calls.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/api/streamerbot/bridge") return new Response("U0JBRQ==");
    return Response.json({
      installed: state.installed,
      status: state.installed ? INSTALLED : NO_BRIDGE,
    });
  };
  return { state, fetch: fetch as typeof globalThis.fetch };
}

test("shows the 3 import steps, the download link and the live status", async () => {
  const api = fakeApi();
  render(<BridgePack base={BASE} fetch={api.fetch} />);
  await settle();
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  const download = screen.getByRole("link", { name: "Download .sb" });
  expect(download.getAttribute("href")).toBe(`${BASE}/api/streamerbot/bridge.sb`);
  expect(download.hasAttribute("download")).toBe(true);
  expect(screen.getByText(/Import the "HypeDesk Bridge" action pack/)).toBeTruthy();
  expect(api.state.calls).toEqual(["POST /api/streamerbot/bridge/check"]);
});

test("copies the import string to the clipboard", async () => {
  const api = fakeApi();
  const writeText = vi.fn(async () => {});
  stubClipboard({ writeText });
  render(<BridgePack base={BASE} fetch={api.fetch} />);
  fireEvent.click(screen.getByRole("button", { name: "Copy import string" }));
  await settle();
  expect(writeText).toHaveBeenCalledWith("U0JBRQ==");
  expect(screen.getByText("Copied ✓")).toBeTruthy();
});

test("Check again re-reads the pack and shows it installed", async () => {
  const api = fakeApi();
  render(<BridgePack base={BASE} fetch={api.fetch} />);
  await settle();
  api.state.installed = true;
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await settle();
  expect(screen.getByText(/is installed/)).toBeTruthy();
  expect(api.state.calls.filter((c) => c.endsWith("/check"))).toHaveLength(2);
});

test("a core that does not answer shows an error, not a status", async () => {
  render(
    <BridgePack base={BASE} fetch={(async () => new Response(null, { status: 500 })) as never} />,
  );
  await settle();
  expect(screen.getByRole("alert").textContent).toContain("Could not check");
  expect(screen.queryByText(/Checking/)).toBeNull();
});

test("a failed copy points to the download instead", async () => {
  stubClipboard({ writeText: vi.fn(async () => Promise.reject(new Error("denied"))) });
  render(<BridgePack base={BASE} fetch={fakeApi().fetch} />);
  fireEvent.click(screen.getByRole("button", { name: "Copy import string" }));
  await settle();
  expect(screen.getByText("Could not copy. Use Download .sb instead.")).toBeTruthy();
});

test("Check again is disabled while the check on mount is still running", async () => {
  let answer!: () => void;
  const api = fakeApi();
  const fetch = ((url: string, init?: RequestInit) =>
    new Promise<Response>((r) => {
      answer = () => r(api.fetch(url, init));
    })) as typeof globalThis.fetch;
  render(<BridgePack base={BASE} fetch={fetch} />);
  const again = screen.getByRole("button", { name: "Check again" }) as HTMLButtonElement;
  expect(again.disabled).toBe(true);
  answer();
  await settle();
  expect(again.disabled).toBe(false);
});
