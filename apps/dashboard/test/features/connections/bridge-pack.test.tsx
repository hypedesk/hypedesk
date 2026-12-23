// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { BridgePack } from "../../../src/features/connections/BridgePack.tsx";
import "../../../src/lib/i18n.ts";
import { recordingFetch, settle, stubClipboard, withCore } from "../../support/helpers.ts";

const BASE = "http://127.0.0.1:4848";
const NO_BRIDGE = { code: "streamerbot.noBridge", params: { action: "HypeDesk Bridge" } };
const INSTALLED = { code: "streamerbot.bridgeInstalled", params: { action: "HypeDesk Bridge" } };

function fakeApi() {
  const state = { installed: false };
  const api = recordingFetch(({ path }) => {
    if (path === "/api/streamerbot/bridge") return new Response("U0JBRQ==");
    return Response.json({
      installed: state.installed,
      status: state.installed ? INSTALLED : NO_BRIDGE,
    });
  });
  return { ...api, state };
}
const checks = (api: ReturnType<typeof fakeApi>) =>
  api.calls.filter((c) => c.path.endsWith("/check")).length;

test("offers the download and checks on mount whether the pack is installed", async () => {
  const api = fakeApi();
  render(<BridgePack />, withCore(api.fetch, BASE));
  await settle();
  const download = screen.getByRole("link", { name: "Download .sb" });
  expect(download.getAttribute("href")).toBe(`${BASE}/api/streamerbot/bridge.sb`);
  expect(download.hasAttribute("download")).toBe(true);
  expect(checks(api)).toBe(1);
});

test("copies the import string to the clipboard", async () => {
  const api = fakeApi();
  const writeText = vi.fn(async () => {});
  stubClipboard({ writeText });
  render(<BridgePack />, withCore(api.fetch, BASE));
  fireEvent.click(screen.getByRole("button", { name: "Copy import string" }));
  await settle();
  expect(writeText).toHaveBeenCalledWith("U0JBRQ==");
  expect(screen.getByText("Copied ✓")).toBeTruthy();
});

test("Check again re-reads the pack and shows it installed", async () => {
  const api = fakeApi();
  render(<BridgePack />, withCore(api.fetch, BASE));
  await settle();
  api.state.installed = true;
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await settle();
  expect(screen.getByText(/is installed/)).toBeTruthy();
  expect(checks(api)).toBe(2);
});

test("a core that does not answer shows an error, not a status", async () => {
  render(
    <BridgePack />,
    withCore((async () => new Response(null, { status: 500 })) as never, BASE),
  );
  await settle();
  expect(screen.getByRole("alert").textContent).toContain("Could not check");
});

test("a failed copy points to the download instead", async () => {
  stubClipboard({ writeText: vi.fn(async () => Promise.reject(new Error("denied"))) });
  render(<BridgePack />, withCore(fakeApi().fetch, BASE));
  fireEvent.click(screen.getByRole("button", { name: "Copy import string" }));
  await settle();
  expect(screen.getByText("Could not copy. Use Download .sb instead.")).toBeTruthy();
});
