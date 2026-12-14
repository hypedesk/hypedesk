// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { resolveSettings, type SourceState, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { fakeHost } from "@hypedesk/widget-sdk/testing";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, test } from "vitest";
import { useChatStore } from "../../../../src/features/panel/widgets/chat/store.ts";
import { userCard } from "../../../../src/features/panel/widgets/user-card/index.tsx";
import { CoreError } from "../../../../src/lib/messages.ts";
import { message } from "./chat/messages.ts";

beforeEach(() => useChatStore.getState().clear());

const mods = { deleteMessage: true, timeout: true, ban: true };
const source = (
  platform: SourceState["platform"],
  capabilities: Partial<typeof mods>,
  unsupported?: SourceState["unsupported"],
): SourceState =>
  ({
    id: `${platform}:streamerbot`,
    platform,
    kind: "streamerbot",
    status: "connected",
    capabilities,
    ...(unsupported ? { unsupported } : {}),
  }) as SourceState;

function setup(sources: SourceState[] = [source("twitch", mods)], settings = {}) {
  const fake = fakeHost();
  fake.sources.set(sources);
  const Card = userCard.component;
  render(
    <WidgetHostProvider host={fake.host}>
      <Card
        instanceId="user-1"
        settings={resolveSettings(userCard, settings)}
        setSettings={() => {}}
      />
    </WidgetHostProvider>,
  );
  return fake;
}

// User0 (u0) wrote messages 0, 7 and 14.
function chatAndSelect(fake: ReturnType<typeof fakeHost>, over = {}) {
  act(() => {
    for (let n = 0; n < 15; n++) fake.messages.emit(message(n, n === 14 ? over : {}));
    useChatStore.getState().select((useChatStore.getState().messages[14] ?? message(14)).user);
  });
}

test("until a user is selected, a centered hint says how to pick one (issue 352)", () => {
  setup();
  const hint = screen.getByText(
    "Pick a message to see who wrote it: click it, or use ↑ ↓ and Enter.",
  );
  const empty = hint.closest(".hd-user-empty");
  expect(empty?.querySelector("svg[aria-hidden='true']")).toBeTruthy();
});

test("shows the platform, roles, badges and recent messages, newest first", () => {
  const fake = setup();
  chatAndSelect(fake, {
    user: {
      ...message(14).user,
      badges: [{ id: "vip/1", label: "VIP", imageUrl: "https://example.test/vip.png" }],
      roles: { broadcaster: false, mod: true, vip: true, subscriber: true },
    },
  });
  expect(screen.getByRole("heading", { name: "User0" })).toBeTruthy();
  expect(screen.getByText("Twitch · Moderator · VIP · Subscriber")).toBeTruthy();
  expect(screen.getByRole("img", { name: "VIP" })).toBeTruthy();
  expect(screen.getByText("3 messages this session")).toBeTruthy();
  const items = within(screen.getByRole("list", { name: "Recent messages" })).getAllByRole(
    "listitem",
  );
  expect(items.map((li) => li.querySelector("q")?.textContent)).toEqual([
    "hello 14",
    "hello 7",
    "hello 0",
  ]);
});

test("renders emotes in the recent messages, like the chat", () => {
  const fake = setup();
  const emote = {
    type: "emote",
    name: ":sticker:",
    imageUrl: "https://x/s",
    provider: "native",
  } as const;
  chatAndSelect(fake, { text: ":sticker:", fragments: [emote] });
  const list = screen.getByRole("list", { name: "Recent messages" });
  expect(within(list).getByRole("img", { name: ":sticker:" }).getAttribute("src")).toBe(
    "https://x/s",
  );
});

test("limits the recent messages to the setting", () => {
  const fake = setup(undefined, { recentMessages: 2 });
  chatAndSelect(fake);
  expect(
    within(screen.getByRole("list", { name: "Recent messages" })).getAllByRole("listitem"),
  ).toHaveLength(2);
});

test("deletes a message, times out with the picked duration and bans after confirming", async () => {
  const fake = setup();
  chatAndSelect(fake);
  const [first] = screen.getAllByRole("button", { name: "Delete message" });
  await act(async () => fireEvent.click(first as HTMLElement));
  expect(fake.calls).toContainEqual(["deleteMessage", "twitch:m14"]);

  fireEvent.change(screen.getByRole("combobox", { name: "Timeout duration" }), {
    target: { value: "3600" },
  });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Timeout" })));
  expect(fake.calls).toContainEqual([
    "timeout",
    { platform: "twitch", userId: "u0", seconds: 3600 },
  ]);

  fireEvent.click(screen.getByRole("button", { name: "Ban" }));
  expect(fake.calls.some(([name]) => name === "ban")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("button", { name: "Confirm ban" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Ban" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Confirm ban" })));
  expect(fake.calls).toContainEqual(["ban", { platform: "twitch", userId: "u0" }]);
});

test("disables what the source can't do, with the translated reason", () => {
  const fake = setup([
    source("twitch", {}, { timeout: { code: "streamerbot.noBridge", params: { action: "Mod" } } }),
  ]);
  chatAndSelect(fake);
  const timeout = screen.getByRole("button", { name: "Timeout" }) as HTMLButtonElement;
  expect(timeout.disabled).toBe(true);
  const why = 'Import the "Mod" action pack into Streamer.bot to reply and moderate.';
  expect(timeout.parentElement?.getAttribute("title")).toBe(why);
  expect(screen.getByText(`Timeout: ${why}`)).toBeTruthy();
  // No reason from the source: a generic one.
  const ban = screen.getByRole("button", { name: "Ban" }) as HTMLButtonElement;
  expect(ban.disabled).toBe(true);
  expect(ban.parentElement?.getAttribute("title")).toBe(
    "No connected source for this platform can do this.",
  );
  for (const b of screen.getAllByRole("button", { name: "Delete message" }))
    expect((b as HTMLButtonElement).disabled).toBe(true);
});

test("shows a failed action's error", async () => {
  const fake = setup();
  fake.host.actions.ban = () => Promise.reject(new CoreError("streamerbot.unknownUser"));
  chatAndSelect(fake);
  fireEvent.click(screen.getByRole("button", { name: "Ban" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Confirm ban" })));
  expect(screen.getByRole("alert").textContent).toContain(
    "HypeDesk has not seen this user in chat yet.",
  );
});

test("a moderation action is disabled and busy while it runs", async () => {
  const fake = setup();
  let finish = () => {};
  fake.host.actions.timeout = () => new Promise<void>((r) => (finish = r));
  chatAndSelect(fake);
  const timeout = screen.getByRole("button", { name: "Timeout" }) as HTMLButtonElement;
  fireEvent.click(timeout);
  expect(timeout.disabled).toBe(true);
  expect(timeout.getAttribute("aria-busy")).toBe("true");
  await act(async () => finish());
  expect(timeout.disabled).toBe(false);
});
