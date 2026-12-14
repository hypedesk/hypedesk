// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { StreamEvent as StreamEventSchema } from "@hypedesk/shared";
import events from "@hypedesk/shared/fixtures/chat-events.json";
import { resolveSettings, type StreamEvent, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { SettingsForm } from "../../../../../src/features/panel/WidgetSettingsForm.tsx";
import { chat } from "../../../../../src/features/panel/widgets/chat/index.ts";
import { useChatStore } from "../../../../../src/features/panel/widgets/chat/store.ts";
import { setLanguage } from "../../../../../src/lib/i18n.ts";
import { fakeCore } from "../../../../support/fake-core.ts";
import { mockLayout } from "../../../../support/helpers.ts";
import { message } from "./messages.ts";

// happy-dom has no layout: give the list a 600 px viewport and every row 28 px.
beforeAll(() => {
  mockLayout();
  // The first render and message in a worker pay one-time costs (React's first commit, happy-dom,
  // ICU data for Intl.DateTimeFormat): ~25 ms on a dev machine, 0.5-1 s on a CI runner and up to
  // 5 s on a loaded Windows one (#299). Pay them here, under the hook timeout, not in a test's.
  setup().frame("message", message(1));
  cleanup();
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
beforeEach(() => useChatStore.getState().clear());

function setup(settings: Record<string, unknown> = {}, sources: unknown[] = []) {
  const core = fakeCore(sources);
  const Chat = chat.component;
  const view = (s: Record<string, unknown>) => (
    <WidgetHostProvider host={core.host}>
      <Chat instanceId="chat-1" settings={resolveSettings(chat, s)} setSettings={() => {}} />
    </WidgetHostProvider>
  );
  const r = render(view(settings));
  return {
    ...core,
    log: () => screen.getByRole("log", { name: "Unified chat" }),
    rerender: (s: Record<string, unknown>) => r.rerender(view(s)),
  };
}

const rows = () => screen.queryAllByRole("article");

test("shows each message with its platform, name and text, and an empty state before that", () => {
  const { frame, log } = setup();
  expect(within(log()).getByText("Waiting for chat messages…")).toBeTruthy();
  frame("message", message(1, { timestamp: new Date(2026, 0, 1, 21, 2).getTime() }));
  frame("message", message(2, { id: "kick:m2", platform: "kick" }));
  const [twitch, kick] = rows();
  expect(twitch?.dataset.platform).toBe("twitch");
  expect(within(twitch as HTMLElement).getByRole("img", { name: "Twitch" }).tagName).toBe("svg");
  expect(within(twitch as HTMLElement).getByText("User1")).toBeTruthy();
  expect(twitch?.textContent).toContain("hello 1");
  expect(within(twitch as HTMLElement).getByText("21:02")).toBeTruthy();
  expect(within(kick as HTMLElement).getByRole("img", { name: "Kick" })).toBeTruthy();
});

test("shows user badges before the name, as images or text, unless hidden", () => {
  const user = message(1).user;
  const badged = message(1, {
    user: {
      ...user,
      badges: [
        { id: "moderator/1", imageUrl: "https://cdn.example/mod.png", label: "Moderator" },
        { id: "founder/0", label: "Founder" },
      ],
    },
  });
  const { frame, rerender } = setup();
  frame("message", badged);
  const row = rows()[0] as HTMLElement;
  const mod = within(row).getByRole("img", { name: "Moderator" });
  expect(mod.getAttribute("src")).toBe("https://cdn.example/mod.png");
  const founder = within(row).getByText("Founder");
  const name = within(row).getByText("User1");
  expect(founder.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  rerender({ showBadges: false });
  expect(within(row).queryByRole("img", { name: "Moderator" })).toBeNull();
  expect(within(row).queryByText("Founder")).toBeNull();
});

test("renders emotes, mentions and replies from fragments", () => {
  const { frame } = setup();
  frame(
    "message",
    message(1, {
      text: "@streamer Kappa nice",
      fragments: [
        { type: "mention", login: "streamer" },
        { type: "text", text: " " },
        {
          type: "emote",
          name: "Kappa",
          imageUrl: "https://cdn.example/kappa.png",
          provider: "native",
        },
        { type: "text", text: " nice" },
      ],
      replyTo: { id: "twitch:m0", login: "luna", text: "what's next?" },
    }),
  );
  const [row] = rows();
  const emote = within(row as HTMLElement).getByRole("img", { name: "Kappa" });
  expect(emote.getAttribute("src")).toBe("https://cdn.example/kappa.png");
  expect(within(row as HTMLElement).getByText("@streamer")).toBeTruthy();
  expect(within(row as HTMLElement).getByText("Replying to @luna: what's next?")).toBeTruthy();
});

test("settings: platform filter, timestamps, mention and first-time highlights", () => {
  const { frame, rerender } = setup({ mentionNames: ["Streamer"] });
  frame("message", message(1, { isFirstMessage: true }));
  frame("message", message(2, { id: "tiktok:m2", platform: "tiktok" }));
  frame(
    "message",
    message(3, { fragments: [{ type: "mention", login: "streamer" }], text: "@streamer" }),
  );
  expect(rows()).toHaveLength(3);
  expect(screen.getByText("First message")).toBeTruthy();
  expect(rows()[0]?.className).toContain("hd-chat-first");
  expect(rows()[2]?.className).toContain("hd-chat-mention");
  expect(screen.getAllByText(/^\d\d:\d\d$/)).toHaveLength(3);

  rerender({
    mentionNames: ["streamer"],
    platforms: ["twitch"],
    showTimestamps: false,
    highlightMentions: false,
    highlightFirstMessage: false,
  });
  expect(rows().map((r) => r.dataset.platform)).toEqual(["twitch", "twitch"]);
  expect(screen.queryByText("First message")).toBeNull();
  expect(screen.queryAllByText(/^\d\d:\d\d$/)).toHaveLength(0);
  expect(rows()[1]?.className).not.toContain("hd-chat-mention");
});

test("mentions of the connected accounts are highlighted without any setting", async () => {
  const twitch = {
    id: "twitch:streamerbot",
    platform: "twitch",
    kind: "streamerbot",
    status: "connected",
    capabilities: {},
    account: { login: "Streamer_TW", displayName: "Streamer_TW" },
  };
  const { frame, open, rerender } = setup({}, [twitch]);
  await open();
  const mention = (n: number, login: string) =>
    message(n, { fragments: [{ type: "mention", login }], text: `@${login}` });
  frame("message", mention(1, "streamer_tw"));
  frame("message", mention(2, "someone_else"));
  expect(rows().map((r) => r.className.includes("hd-chat-mention"))).toEqual([true, false]);
  rerender({ mentionNames: ["someone_else"] });
  expect(rows().map((r) => r.className.includes("hd-chat-mention"))).toEqual([true, true]);
  rerender({ highlightMentions: false });
  expect(rows().map((r) => r.className.includes("hd-chat-mention"))).toEqual([false, false]);
});

test("deleted messages are struck through or hidden, per setting", () => {
  const { frame, rerender } = setup();
  frame("message", message(1));
  frame("message", message(2));
  frame("delete", {
    deletion: {
      scope: "message",
      messageId: "twitch:m1",
      platform: "twitch",
      sourceId: "twitch:streamerbot",
      timestamp: 0,
    },
  });
  expect(rows()[0]?.className).toContain("hd-chat-deleted");
  expect(within(rows()[0] as HTMLElement).getByText("(deleted)")).toBeTruthy();
  rerender({ deletedMessages: "hide" });
  expect(rows()).toHaveLength(1);
});

test("names use the text color; the platform color stays on the bar and the icon (#338)", () => {
  const style = document.createElement("style");
  style.textContent = `:root { --color-text-primary: rgb(1, 2, 3); --color-platform-twitch: rgb(145, 70, 255); }
${readFileSync(`${import.meta.dirname}/../../../../../src/features/panel/widgets/chat/chat.css`, "utf8")}`;
  document.head.append(style);
  try {
    const { frame } = setup();
    frame("message", message(1));
    const row = rows()[0] as HTMLElement;
    const name = within(row).getByText("User1");
    expect(getComputedStyle(name).color).toBe("rgb(1, 2, 3)");
    expect(getComputedStyle(row).borderLeftColor).toBe("rgb(145, 70, 255)");
    const icon = within(row).getByRole("img", { name: "Twitch" });
    expect(getComputedStyle(icon).color).toBe("rgb(145, 70, 255)");
  } finally {
    style.remove();
  }
});

test("clicking a message selects it and its user for the user card", () => {
  const { frame } = setup();
  frame("message", message(4));
  fireEvent.click(screen.getByText("User4"));
  expect(useChatStore.getState().selectedUser?.id).toBe("u4");
  expect(useChatStore.getState().selectedMessage?.id).toBe("twitch:m4");
  expect(rows()[0]?.getAttribute("aria-current")).toBe("true");
});

// Roving tabindex (issue 341): the log is one Tab stop, whatever the number of messages.
test("the chat log is a single Tab stop: the newest message, or the selected one", () => {
  const { frame, log } = setup();
  for (let n = 1; n <= 5; n++) frame("message", message(n));
  const stops = () => log().querySelectorAll('[tabindex="0"], button, a[href]');
  expect(stops()).toHaveLength(1);
  expect(stops()[0]?.textContent).toContain("hello 5");
  act(() => useChatStore.getState().focusMessage(useChatStore.getState().messages[1] as never));
  expect(stops()).toHaveLength(1);
  expect(stops()[0]?.textContent).toContain("hello 2");
});

test("Up/Down/Home/End move the selected message; Enter opens the user card", () => {
  const { frame } = setup();
  for (let n = 1; n <= 5; n++) frame("message", message(n));
  const state = () => useChatStore.getState();
  const last = rows().at(-1) as HTMLElement;
  last.focus();
  fireEvent.keyDown(last, { key: "ArrowUp" });
  expect(state().selectedMessage?.id).toBe("twitch:m4");
  expect(document.activeElement?.textContent).toContain("hello 4");
  expect(state().selectedUser).toBeNull(); // moving does not open the card
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Home" });
  expect(state().selectedMessage?.id).toBe("twitch:m1");
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowUp" }); // stays at the top
  expect(state().selectedMessage?.id).toBe("twitch:m1");
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
  expect(document.activeElement?.textContent).toContain("hello 2");
  expect(document.activeElement?.getAttribute("aria-current")).toBe("true");
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Enter" });
  expect(state().selectedUser?.id).toBe("u2");
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "End" });
  expect(state().selectedMessage?.id).toBe("twitch:m5");
});

test("10,000 messages render only the visible rows, and the list keeps up with more", () => {
  for (let n = 0; n < 10_000; n++) useChatStore.getState().add(message(n));
  const { frame } = setup();
  expect(rows().length).toBeGreaterThan(0);
  expect(rows().length).toBeLessThan(100);
  // It opens at the newest message.
  expect(rows().at(-1)?.textContent).toContain("hello 9999");
  for (let n = 10_000; n < 10_020; n++) frame("message", message(n));
  expect(rows().length).toBeLessThan(100);
  expect(rows().at(-1)?.textContent).toContain("hello 10019");
});

test("the settings form shows translated titles, descriptions and options", () => {
  act(() => setLanguage("es"));
  render(
    <SettingsForm def={chat} title="Chat" stored={{}} onSave={() => {}} onCancel={() => {}} />,
  );
  expect(screen.getByRole("group", { name: "Plataformas" })).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Mostrar la hora" })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Mensajes borrados" })).toBeTruthy();
  expect(screen.getByRole("option", { name: "Ocultarlos" })).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Donaciones" })).toBeTruthy();
  expect(screen.queryByText(/showTimestamps|mentionNames|deletedMessages/)).toBeNull();
});

test("header chips show and toggle the platforms that have a chat source", async () => {
  const source = (platform: string) => ({
    id: `${platform}:x`,
    platform,
    kind: "streamerbot",
    status: "connected",
    capabilities: {},
  });
  const core = fakeCore(["twitch", "kick", "youtube", "donations"].map(source));
  const setSettings = vi.fn();
  const Header = chat.header as NonNullable<typeof chat.header>;
  render(
    <WidgetHostProvider host={core.host}>
      <Header
        instanceId="chat-1"
        settings={resolveSettings(chat, { platforms: ["twitch", "kick", "tiktok"] })}
        setSettings={setSettings}
      />
    </WidgetHostProvider>,
  );
  await core.open();
  const group = screen.getByRole("group", { name: "Platforms" });
  const chips = within(group).getAllByRole("button");
  expect(chips.map((c) => [c.getAttribute("aria-label"), c.getAttribute("aria-pressed")])).toEqual([
    ["Twitch", "true"],
    ["Kick", "true"],
    ["YouTube", "false"],
  ]);
  expect(chips[0]?.textContent).toBe("TW");
  fireEvent.click(chips[0] as HTMLElement);
  expect(setSettings).toHaveBeenLastCalledWith({ platforms: ["kick", "tiktok"] });
  fireEvent.click(chips[2] as HTMLElement);
  expect(setSettings).toHaveBeenLastCalledWith({
    platforms: ["twitch", "kick", "tiktok", "youtube"],
  });
});

// Recorded (or synthetic, until #92) Streamer.bot payloads, as the core normalizes them (issue 216):
// a snapshot in @hypedesk/shared that a core test keeps equal to the normalizer's output.
const fixture = (name: keyof typeof events) => StreamEventSchema.parse(events[name]) as StreamEvent;

test("redemptions, subs and resubs with a message show as highlighted rows; without one they don't", () => {
  const { frame } = setup({ platforms: ["twitch"] });
  frame("event", fixture("Twitch.RewardRedemption")); // recorded with an empty user_input
  frame("event", fixture("Twitch.Sub"));
  frame("event", fixture("Twitch.Follow"));
  expect(rows()).toHaveLength(0);

  frame("event", fixture("Twitch.RewardRedemption.withInput"));
  frame("event", fixture("Twitch.ReSub"));
  frame("event", { ...fixture("Kick.Resubscription"), message: "kick resub" }); // Twitch only
  const [redemption, resub] = rows();
  expect(rows()).toHaveLength(2);
  expect(redemption?.classList.contains("hd-chat-event")).toBe(true);
  expect(redemption?.textContent).toContain("User104 🎁 redeemed Aguita: read this please");
  expect(resub?.textContent).toMatch(/resubscribed \(\d+ months\): 6 months!$/);
});

test("Kick event rows follow the platform filter too", () => {
  const { frame } = setup({ platforms: ["kick"] });
  frame("event", fixture("Twitch.ReSub"));
  frame("event", { ...fixture("Kick.Resubscription"), message: "kick resub" });
  const [row] = rows();
  expect(rows()).toHaveLength(1);
  expect(row?.dataset.platform).toBe("kick");
  expect(row?.textContent).toContain("⭐ resubscribed (4 months): kick resub");
});

// Issue 386: dockview moves a panel by re-inserting its element (a stack, a split, a tab shown
// again), and the browser resets a re-inserted element's scroll to the top without a scroll
// event. The list then rendered the old rows below an empty viewport.
async function moveToAnotherGroup(log: HTMLElement) {
  const panel = log.closest(".hd-chat")?.parentElement as HTMLElement;
  const group = document.createElement("div");
  document.body.append(group);
  panel.remove();
  log.scrollTop = 0; // what the browser does to a re-inserted element
  group.append(panel);
  // The chat puts the scroll back on the next frame, once the group has its size.
  await act(() => new Promise(requestAnimationFrame));
}

test("after its panel moves to another group, the chat shows the latest messages again", async () => {
  for (let n = 0; n < 200; n++) useChatStore.getState().add(message(n));
  const { log } = setup();
  expect(log().scrollTop).toBeGreaterThan(0);
  // The new group is shorter: the bottom is further down than before the move.
  Object.defineProperty(log(), "scrollHeight", { value: 5900, configurable: true });
  await moveToAnotherGroup(log());
  expect(log().scrollTop).toBe(5900);
  expect(rows().at(-1)?.textContent).toContain("hello 199");
});

test("a chat scrolled up keeps its place when its panel moves", async () => {
  for (let n = 0; n < 200; n++) useChatStore.getState().add(message(n));
  const { log } = setup();
  Object.defineProperty(log(), "scrollHeight", { value: 200 * 28 + 600, configurable: true });
  act(() => {
    log().scrollTop = 1000;
    fireEvent.scroll(log());
  });
  await moveToAnotherGroup(log());
  expect(log().scrollTop).toBe(1000);
});
