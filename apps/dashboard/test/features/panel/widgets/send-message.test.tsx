// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { type SourceState, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { fakeHost } from "@hypedesk/widget-sdk/testing";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import "../../../../src/lib/i18n.ts";
import { sendMessage } from "../../../../src/features/panel/widgets/send-message/index.tsx";
import { CoreError } from "../../../../src/lib/messages.ts";

const source = (
  platform: SourceState["platform"],
  sendMessage: boolean,
  unsupported?: SourceState["unsupported"],
): SourceState =>
  ({
    id: `${platform}:streamerbot`,
    platform,
    kind: "streamerbot",
    status: "connected",
    capabilities: { sendMessage },
    ...(unsupported ? { unsupported } : {}),
  }) as SourceState;

function setup(sources: SourceState[]) {
  const fake = fakeHost();
  fake.sources.set(sources);
  const pending: { platform: string; text: string; resolve(): void; reject(e: Error): void }[] = [];
  const send = vi.fn(
    (m: { platform: string; text: string }) =>
      new Promise<void>((resolve, reject) => pending.push({ ...m, resolve, reject })),
  );
  fake.host.actions.sendMessage = send;
  const Widget = sendMessage.component;
  render(
    <WidgetHostProvider host={fake.host}>
      <Widget instanceId="send-1" settings={{}} setSettings={() => {}} />
    </WidgetHostProvider>,
  );
  const input = () => screen.getByRole("textbox", { name: "Message" }) as HTMLInputElement;
  const type = (text: string) => fireEvent.change(input(), { target: { value: text } });
  const submit = () => fireEvent.click(screen.getByRole("button", { name: "Send" }));
  const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
  return { fake, send, pending, input, type, submit, box };
}

test("offers each chat platform; those that can't send are disabled, the reason as a tooltip", () => {
  const { box } = setup([
    source("twitch", true),
    source("kick", false, { sendMessage: { code: "streamerbot.noAuth" } }),
    source("donations", false, { sendMessage: { code: "streamerbot.donationsOnly" } }),
  ]);
  expect(screen.getByRole("group", { name: "Send to" })).toBeTruthy();
  expect(box("Twitch").checked).toBe(true);
  expect(box("Twitch").disabled).toBe(false);
  expect(box("Kick").disabled).toBe(true);
  expect(box("Kick").checked).toBe(false);
  expect(box("Kick").getAttribute("aria-describedby")).toBeTruthy();
  const reason = document.getElementById(box("Kick").getAttribute("aria-describedby") as string);
  const why =
    "Enable WebSocket authentication in Streamer.bot (Servers/Clients → WebSocket Server) to send messages.";
  expect(reason?.textContent).toBe(why);
  // A tooltip, not a permanent line (#348).
  expect(reason?.hidden).toBe(true);
  expect(box("Kick").title).toBe(why);
  expect(box("Kick").closest("label")?.title).toBe(why);
  expect(box("Twitch").title).toBe("");
  expect(screen.queryByRole("checkbox", { name: "Donations" })).toBeNull();
});

test("a platform is enabled when any of its sources can send", () => {
  const { box } = setup([
    source("twitch", false, {
      sendMessage: { code: "source.notConnected", params: { service: "Streamer.bot" } },
    }),
    { ...source("twitch", true), id: "twitch:direct" },
  ]);
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  expect(box("Twitch").disabled).toBe(false);
});

test("sends once per checked platform through the host and clears the input", async () => {
  const { send, type, submit, input, box } = setup([
    source("twitch", true),
    source("kick", true),
    source("tiktok", true),
  ]);
  fireEvent.click(box("Kick"));
  type("hello chat");
  submit();
  expect(send.mock.calls.map(([m]) => m)).toEqual([
    { platform: "twitch", text: "hello chat" },
    { platform: "tiktok", text: "hello chat" },
  ]);
  expect(input().value).toBe("");
});

test("Enter sends; an empty message or no target can't be sent", () => {
  const { send, type, input, box } = setup([source("twitch", true)]);
  const button = () => screen.getByRole("button", { name: "Send" }) as HTMLButtonElement;
  expect(button().disabled).toBe(true);
  type("   ");
  expect(button().disabled).toBe(true);
  type("hi");
  fireEvent.click(box("Twitch"));
  expect(button().disabled).toBe(true);
  fireEvent.click(box("Twitch"));
  fireEvent.submit(input());
  expect(send).toHaveBeenCalledWith({ platform: "twitch", text: "hi" });
  expect(input().maxLength).toBe(500);
});

test("shows the sends still waiting on the source's rate limit", async () => {
  const { pending, type, submit } = setup([source("twitch", true)]);
  type("one");
  submit();
  type("two");
  submit();
  const status = screen.getByRole("status");
  expect(status.textContent).toBe("Twitch: 2 queued");
  await act(async () => pending[0]?.resolve());
  expect(status.textContent).toBe("Twitch: 1 queued");
  await act(async () => pending[1]?.resolve());
  expect(status.textContent).toBe("");
});

test("errors name the platform, the message and a clear reason", async () => {
  const { pending, type, submit } = setup([source("twitch", true), source("kick", true)]);
  type("gg");
  submit();
  await act(async () => {
    pending[0]?.reject(new Error("unsupported"));
    pending[1]?.reject(new CoreError("streamerbot.unknownUser"));
  });
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toContain(
    'Not sent to Twitch ("gg"): this platform can\'t send messages right now',
  );
  expect(alert.textContent).toContain(
    'Not sent to Kick ("gg"): HypeDesk has not seen this user in chat yet.',
  );
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("with no chat source, says so instead of an empty selector", () => {
  setup([]);
  expect(screen.getByText("No chat platform connected")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
});
