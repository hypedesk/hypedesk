// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { WidgetHostProvider } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { connectionStatus } from "../../../../src/features/panel/widgets/connection-status/index.tsx";
import { CoreError } from "../../../../src/lib/messages.ts";
import { fakeCore } from "../../../support/fake-core.ts";

const sources = [
  {
    id: "twitch:streamerbot",
    platform: "twitch",
    kind: "streamerbot",
    capabilities: {},
    unsupported: {
      ban: { code: "streamerbot.noBridge", params: { action: "HypeDesk Bridge" } },
      polls: { code: "source.notYet", params: { service: "Streamer.bot" } },
    },
    status: "connected",
  },
  {
    id: "tiktok:tikfinity",
    platform: "tiktok",
    kind: "tikfinity",
    capabilities: {},
    status: "reconnecting",
    detail: {
      code: "connection.retryingCause",
      params: {
        cause: "tikfinity.unreachable",
        url: "ws://127.0.0.1:21213/",
        seconds: 2,
        attempt: 1,
      },
    },
  },
  {
    id: "kick:streamerbot",
    platform: "kick",
    kind: "streamerbot",
    capabilities: {},
    status: "error",
    detail: { code: "source.wrongPassword", params: { service: "Streamer.bot" } },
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
  expect(row("Twitch (Streamer.bot)").textContent).toContain("connected");
  const tiktok = row("TikTok (TikFinity)");
  expect(tiktok.textContent).toContain("reconnecting");
  expect(tiktok.textContent).toContain("Cannot reach TikFinity at ws://127.0.0.1:21213/");
  expect(row("Kick (Streamer.bot)").textContent).toContain(
    "Streamer.bot rejected the WebSocket password.",
  );
});

test("status updates from the core show up live", async () => {
  const { core } = await setup();
  core.frame("status", { sourceId: "kick:streamerbot", status: "connected" });
  const kick = row("Kick (Streamer.bot)");
  expect(kick.textContent).toContain("connected");
  expect(kick.textContent).not.toContain("rejected the WebSocket password");
});

test("the reconnect button asks the host to reconnect that source", async () => {
  const { reconnect } = await setup();
  const button = within(row("Kick (Streamer.bot)")).getByRole("button", {
    name: "Reconnect Kick (Streamer.bot)",
  });
  await act(async () => fireEvent.click(button));
  expect(reconnect).toHaveBeenCalledWith("kick:streamerbot");
});

test("a reconnect shows pending (disabled, busy) and then Done", async () => {
  const { reconnect } = await setup();
  let finish = () => {};
  reconnect.mockImplementationOnce(() => new Promise<void>((r) => (finish = r)));
  const button = within(row("Kick (Streamer.bot)")).getByRole("button", {
    name: "Reconnect Kick (Streamer.bot)",
  }) as HTMLButtonElement;
  fireEvent.click(button);
  expect(button.disabled).toBe(true);
  expect(button.getAttribute("aria-busy")).toBe("true");
  await act(async () => finish());
  expect(button.disabled).toBe(false);
  expect(within(row("Kick (Streamer.bot)")).getByRole("status").textContent).toContain("Done");
});

test("a failed reconnect is reported in the row", async () => {
  const { reconnect } = await setup();
  reconnect.mockRejectedValueOnce(
    new CoreError("source.unreachable", { service: "Streamer.bot", url: "ws://x" }),
  );
  const twitch = row("Twitch (Streamer.bot)");
  await act(async () =>
    fireEvent.click(within(twitch).getByRole("button", { name: /^Reconnect/ })),
  );
  expect(within(twitch).getByRole("alert").textContent).toBe(
    "Reconnect failed: Cannot reach Streamer.bot at ws://x.",
  );
});

test("disabled capabilities list their reason", async () => {
  await setup();
  const twitch = row("Twitch (Streamer.bot)");
  expect(within(twitch).getByText("2 actions unavailable")).toBeTruthy();
  expect(twitch.textContent).toContain(
    'Ban users: Import the "HypeDesk Bridge" action pack into Streamer.bot to reply and moderate.',
  );
  expect(twitch.textContent).toContain("Polls: Not available from Streamer.bot yet.");
  expect(within(row("TikTok (TikFinity)")).queryByText(/unavailable/)).toBeNull();
});
