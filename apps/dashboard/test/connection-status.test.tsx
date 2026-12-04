// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { WidgetHostProvider } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { setLanguage } from "../src/i18n.ts";
import { connectionStatus } from "../src/widgets/connection-status/index.tsx";
import { fakeCore } from "./fake-core.ts";

afterEach(() => {
  act(() => setLanguage("en"));
  document.body.replaceChildren();
});

const sources = [
  {
    id: "twitch:streamerbot",
    platform: "twitch",
    kind: "streamerbot",
    capabilities: {},
    unsupported: { ban: "Streamer.bot cannot ban on Twitch", polls: "Not available yet" },
    status: "connected",
  },
  {
    id: "tiktok:tikfinity",
    platform: "tiktok",
    kind: "tikfinity",
    capabilities: {},
    status: "reconnecting",
    detail: "TikFinity is not running",
  },
  {
    id: "kick:streamerbot",
    platform: "kick",
    kind: "streamerbot",
    capabilities: {},
    status: "error",
    detail: "Authentication failed",
  },
];

async function setup(list: unknown[] = sources) {
  const core = fakeCore(list);
  const reconnect = vi.fn(async (_id: string) => {});
  core.host.actions.reconnect = reconnect;
  const Widget = connectionStatus.component;
  render(
    <WidgetHostProvider host={core.host}>
      <Widget instanceId="connections-1" settings={{}} setSettings={() => {}} />
    </WidgetHostProvider>,
  );
  await core.open();
  return { core, reconnect };
}

const row = (name: string) => screen.getByRole("listitem", { name });

test("one row per source: platform, via, status as text and the readable detail", async () => {
  await setup();
  expect(screen.getByRole("list", { name: "Sources" }).children).toHaveLength(3);
  expect(row("Twitch (Streamer.bot)").textContent).toContain("connected");
  const tiktok = row("TikTok (TikFinity)");
  expect(tiktok.textContent).toContain("reconnecting");
  expect(tiktok.textContent).toContain("TikFinity is not running");
  expect(row("Kick (Streamer.bot)").textContent).toContain("Authentication failed");
});

test("status updates from the core show up live", async () => {
  const { core } = await setup();
  core.frame("status", { sourceId: "kick:streamerbot", status: "connected" });
  const kick = row("Kick (Streamer.bot)");
  expect(kick.textContent).toContain("connected");
  expect(kick.textContent).not.toContain("Authentication failed");
});

test("the reconnect button asks the host to reconnect that source", async () => {
  const { reconnect } = await setup();
  const button = within(row("Kick (Streamer.bot)")).getByRole("button", {
    name: "Reconnect Kick (Streamer.bot)",
  });
  await act(async () => fireEvent.click(button));
  expect(reconnect).toHaveBeenCalledWith("kick:streamerbot");
});

test("a failed reconnect is reported in the row", async () => {
  const { reconnect } = await setup();
  reconnect.mockRejectedValueOnce(new Error("Streamer.bot unreachable"));
  const twitch = row("Twitch (Streamer.bot)");
  await act(async () =>
    fireEvent.click(within(twitch).getByRole("button", { name: /^Reconnect/ })),
  );
  expect(within(twitch).getByRole("alert").textContent).toBe(
    "Reconnect failed: Streamer.bot unreachable",
  );
});

test("disabled capabilities list their reason", async () => {
  await setup();
  const twitch = row("Twitch (Streamer.bot)");
  expect(within(twitch).getByText("2 actions unavailable")).toBeTruthy();
  expect(twitch.textContent).toContain("Ban: Streamer.bot cannot ban on Twitch");
  expect(twitch.textContent).toContain("Polls: Not available yet");
  expect(within(row("TikTok (TikFinity)")).queryByText(/unavailable/)).toBeNull();
});

test("empty state when the core lists no sources", async () => {
  const core = fakeCore([]);
  const Widget = connectionStatus.component;
  render(
    <WidgetHostProvider host={core.host}>
      <Widget instanceId="connections-1" settings={{}} setSettings={() => {}} />
    </WidgetHostProvider>,
  );
  await core.open();
  expect(screen.getByText("No sources configured")).toBeTruthy();
});

test("translated", async () => {
  act(() => setLanguage("es"));
  await setup();
  expect(row("Twitch (Streamer.bot)").textContent).toContain("conectado");
  expect(screen.getByRole("button", { name: "Reconectar Kick (Streamer.bot)" })).toBeTruthy();
});
