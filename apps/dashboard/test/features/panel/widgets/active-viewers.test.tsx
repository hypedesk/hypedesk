// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import {
  type ChatMessage,
  resolveSettings,
  type StreamEvent,
  WidgetHostProvider,
} from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  activeViewers,
  activeViewersWidget,
  track,
  type Viewer,
} from "../../../../src/features/panel/widgets/active-viewers/index.tsx";
import { useChatStore } from "../../../../src/features/panel/widgets/chat/store.ts";
import { setLanguage } from "../../../../src/lib/i18n.ts";
import { fakeCore } from "../../../support/fake-core.ts";

const MIN = 60_000;
const user = (name: string, platform: StreamEvent["platform"] = "twitch") => ({
  platform,
  id: `${platform}:${name}`,
  login: name,
  displayName: name,
  badges: [],
  roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
});
const defaults = activeViewersWidget.defaultSettings;

const build = (acts: [string, StreamEvent["platform"], number, boolean][], max = 100) => {
  const map = new Map<string, Viewer>();
  for (const [name, platform, timestamp, message] of acts)
    track(map, { user: user(name, platform), timestamp, message }, max);
  return map;
};
const names = (v: Viewer[]) => v.map((x) => x.user.displayName);

test("one row per user across messages and events; only chat messages count", () => {
  const map = build([
    ["luna", "twitch", 1 * MIN, true],
    ["luna", "twitch", 2 * MIN, false], // a follow, a gift…
    ["luna", "twitch", 3 * MIN, true],
    ["luna", "kick", 3 * MIN, true], // same login, other platform: another user
  ]);
  const rows = activeViewers(map.values(), defaults, 4 * MIN);
  expect(rows.map((r) => [r.user.id, r.messages, r.lastSeen])).toEqual([
    ["twitch:luna", 2, 3 * MIN],
    ["kick:luna", 1, 3 * MIN],
  ]);
});

test("sorted by last activity; users drop out after the window", () => {
  const map = build([
    ["old", "twitch", 0, true],
    ["mid", "twitch", 5 * MIN, true],
    ["new", "twitch", 9 * MIN, true],
  ]);
  expect(names(activeViewers(map.values(), defaults, 10 * MIN))).toEqual(["new", "mid", "old"]);
  expect(names(activeViewers(map.values(), defaults, 10 * MIN + 1))).toEqual(["new", "mid"]);
  expect(names(activeViewers(map.values(), { ...defaults, minutes: 2 }, 10 * MIN))).toEqual([
    "new",
  ]);
});

test("filters by platform", () => {
  const map = build([
    ["a", "twitch", 1, true],
    ["b", "tiktok", 2, false],
    ["c", "kick", 3, true],
  ]);
  expect(
    names(activeViewers(map.values(), { ...defaults, platforms: ["twitch", "kick"] }, 10)),
  ).toEqual(["c", "a"]);
});

test("keeps at most `max` users, forgetting the least recently seen", () => {
  const map = build(
    [
      ["a", "twitch", 1, true],
      ["b", "twitch", 2, true],
      ["a", "twitch", 3, true],
      ["c", "twitch", 4, true],
    ],
    2,
  );
  expect([...map.values()].map((v) => v.user.displayName).sort()).toEqual(["a", "c"]);
});

const NOW = 1_000_000_000_000;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
  act(() => setLanguage("en"));
  useChatStore.getState().clear();
});
afterEach(() => vi.useRealTimers());

let n = 0;
const msg = (name: string, timestamp: number, platform: StreamEvent["platform"] = "twitch") =>
  ({
    id: `m${++n}`,
    platform,
    sourceId: `${platform}:streamerbot`,
    user: user(name, platform),
    text: "hi",
    fragments: [],
    timestamp,
  }) satisfies ChatMessage;

const mount = async () => {
  const core = fakeCore();
  const W = activeViewersWidget.component;
  render(
    <WidgetHostProvider host={core.host}>
      <W
        instanceId="viewers-1"
        settings={resolveSettings(activeViewersWidget, {})}
        setSettings={() => {}}
      />
    </WidgetHostProvider>,
  );
  await core.open();
  return core;
};

test("lists active users with count, last seen and a header counter; a click opens the user card", async () => {
  const core = await mount();
  expect(screen.getByText("No one active yet")).toBeTruthy();
  core.frame("message", msg("luna", NOW - 2 * MIN));
  core.frame("message", msg("luna", NOW - 2 * MIN));
  core.frame("event", {
    id: "e1",
    platform: "tiktok",
    sourceId: "tiktok:tikfinity",
    timestamp: NOW,
    type: "like",
    user: user("sofi", "tiktok"),
  } satisfies StreamEvent);

  expect(screen.getByText("2 active")).toBeTruthy();
  const rows = within(screen.getByRole("list")).getAllByRole("listitem");
  expect(rows.map((r) => r.textContent)).toEqual([
    expect.stringMatching(/sofi.*0 messages.*just now/),
    expect.stringMatching(/luna.*2 messages.*2 minutes ago/),
  ]);
  fireEvent.click(screen.getByRole("button", { name: "luna" }));
  expect(useChatStore.getState().selectedUser?.id).toBe("twitch:luna");
});

test("a long list is drawn at most once per second, and nothing is lost (#517)", async () => {
  const core = await mount();
  const list = () => screen.getAllByRole("listitem");
  for (let i = 0; i < 60; i++) core.frame("message", msg(`v${i}`, NOW));
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(screen.getByText("60 active")).toBeTruthy();
  const first = list()[0]?.textContent;
  for (let i = 0; i < 20; i++) core.frame("message", msg("v30", NOW + 1000));
  expect(list()[0]?.textContent).toBe(first);
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(list()[0]?.textContent).toMatch(/v30.*21 messages/);
});

test("every string is translated", async () => {
  const core = await mount();
  core.frame("message", msg("luna", NOW - 3 * MIN));
  act(() => setLanguage("es"));
  expect(screen.getByText("1 activo")).toBeTruthy();
  expect(document.body.textContent).toMatch(/1 mensaje.*hace 3 minutos/);
  expect(document.body.textContent).not.toMatch(/active-viewers\.|\{\{/);
});
