// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { WidgetHostProvider } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { connectionStatus } from "../../../../src/features/panel/widgets/connection-status/index.tsx";
import { setLanguage } from "../../../../src/lib/i18n.ts";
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
  expect(screen.getByRole("list", { name: "Sources" }).children).toHaveLength(3);
  expect(row("Twitch (Streamer.bot)").textContent).toContain("connected");
  const tiktok = row("TikTok (TikFinity)");
  expect(tiktok.textContent).toContain("reconnecting");
  expect(tiktok.textContent).toContain(
    "Connection lost: Cannot reach TikFinity at ws://127.0.0.1:21213/. Is TikFinity Desktop running? Retrying in 2 s (attempt 1).",
  );
  expect(row("Kick (Streamer.bot)").textContent).toContain(
    "Streamer.bot rejected the WebSocket password.",
  );
});

test("details and reasons are translated from their codes", async () => {
  await setup();
  act(() => setLanguage("es"));
  expect(row("TikTok (TikFinity)").textContent).toContain(
    "Conexión perdida: No se puede conectar con TikFinity en ws://127.0.0.1:21213/. ¿Está abierto TikFinity Desktop? Reintentando en 2 s (intento 1).",
  );
  expect(row("Twitch (Streamer.bot)").textContent).toContain(
    "Todavía no disponible desde Streamer.bot.",
  );
  expect(row("Twitch (Streamer.bot)").textContent).toContain("conectado");
  expect(screen.getByRole("button", { name: "Reconectar Kick (Streamer.bot)" })).toBeTruthy();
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
