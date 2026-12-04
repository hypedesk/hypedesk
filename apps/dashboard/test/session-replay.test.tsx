// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// #153: a dashboard reloaded mid-session fills chat, activity feed and top gifters from the core's
// replay and shows the same as before the reload; a replay after a socket reconnect adds nothing.
import { resolveSettings, type StreamEvent, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { render } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { activityFeed } from "../src/widgets/activity-feed/index.tsx";
import { chat } from "../src/widgets/chat/index.ts";
import { useChatStore } from "../src/widgets/chat/store.ts";
import { topGifters } from "../src/widgets/top-gifters/index.tsx";
import { fakeCore } from "./fake-core.ts";
import { message } from "./widgets/chat/messages.ts";

// happy-dom has no layout: give the chat a viewport and every row a height (as in chat.test).
beforeAll(() => {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(28);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    return { width: 400, height: this.getAttribute("role") === "log" ? 600 : 28 } as DOMRect;
  });
  vi.stubGlobal("ResizeObserver", undefined);
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  useChatStore.getState().clear();
  document.body.replaceChildren();
});

const cheer = (id: string, name: string, amount: number): StreamEvent => ({
  id,
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  type: "cheer",
  amount,
  timestamp: 1_700_000_000_000,
  user: {
    platform: "twitch",
    id: name,
    login: name,
    displayName: name,
    badges: [],
    roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
  },
});

async function dashboard(before?: (core: ReturnType<typeof fakeCore>) => Promise<void>) {
  const core = fakeCore();
  await before?.(core);
  const [Chat, Feed, Top] = [chat.component, activityFeed.component, topGifters.component];
  const none = () => {};
  const { container } = render(
    <WidgetHostProvider host={core.host}>
      <Chat instanceId="chat" settings={resolveSettings(chat, {})} setSettings={none} />
      <Feed instanceId="feed" settings={resolveSettings(activityFeed, {})} setSettings={none} />
      <Top instanceId="top" settings={resolveSettings(topGifters, {})} setSettings={none} />
    </WidgetHostProvider>,
  );
  await core.open();
  return {
    ...core, // useId differs per mount.
    view: () => container.innerHTML.replaceAll(/_r_\w+_/g, "id"),
  };
}

const events = [cheer("e1", "luna", 100), cheer("e2", "nico", 300), cheer("e3", "luna", 250)];
const stats = { platform: "twitch", viewers: 4, updatedAt: 1_700_000_000_000 };

test("reload mid-session shows the same chat, feed and leaderboard", async () => {
  const live = await dashboard();
  live.frame("stats", stats);
  for (const n of [1, 2, 3]) live.frame("message", message(n));
  for (const e of events) live.frame("event", e);
  live.frame("delete", {
    deletion: {
      scope: "message",
      messageId: "twitch:m2",
      platform: "twitch",
      sourceId: "twitch:streamerbot",
      timestamp: 1,
    },
    affected: [{ ...message(2), deleted: true }],
  });
  const before = live.view();
  expect(before).toContain("hello 3");
  expect(before).toContain("luna");

  // What the core replays to a new client: latest stats, messages with deletions, events.
  const replay: [string, unknown][] = [
    ["stats", stats],
    ...[message(1), { ...message(2), deleted: true }, message(3)].map((m): [string, unknown] => [
      "message",
      m,
    ]),
    ...events.map((e): [string, unknown] => ["event", e]),
  ];

  document.body.replaceChildren();
  useChatStore.getState().clear();
  const reloaded = await dashboard();
  for (const [type, data] of replay) reloaded.frame(type, data, true);
  expect(reloaded.view()).toBe(before);

  // The socket drops and reconnects: the same replay again changes nothing.
  for (const [type, data] of replay) reloaded.frame(type, data, true);
  expect(reloaded.view()).toBe(before);
});

test("widgets mounted after the replay arrived still show it, once (#194)", async () => {
  const live = await dashboard();
  for (const n of [1, 2]) live.frame("message", message(n));
  for (const e of events) live.frame("event", e);
  const before = live.view();

  document.body.replaceChildren();
  useChatStore.getState().clear();
  // First load: the socket opens and the core replays before React mounts the widgets.
  const reloaded = await dashboard(async (core) => {
    await core.open();
    for (const n of [1, 2]) core.frame("message", message(n), true);
    for (const e of events) core.frame("event", e, true);
  });
  expect(reloaded.view()).toBe(before);
  expect(reloaded.view().match(/hello 1/g)).toHaveLength(1);
});
