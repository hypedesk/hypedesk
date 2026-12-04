// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { resolveSettings, type StreamEvent, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { act, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { setLanguage } from "../src/i18n.ts";
import { SettingsForm } from "../src/SettingsForm.tsx";
import { leaderboards, topGifters } from "../src/widgets/top-gifters/index.tsx";
import { fakeCore } from "./fake-core.ts";

afterEach(() => {
  act(() => setLanguage("en"));
  document.body.replaceChildren();
});

const user = (displayName: string, platform: StreamEvent["platform"] = "twitch") => ({
  platform,
  id: `${platform}:${displayName}`,
  login: displayName,
  displayName,
  badges: [],
  roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
});
let n = 0;
const ev = (
  type: StreamEvent["type"],
  name: string,
  amount: number | undefined,
  e: Partial<StreamEvent> = {},
): StreamEvent => {
  const platform = e.platform ?? "twitch";
  return {
    id: `${platform}:${++n}`,
    platform,
    sourceId: `${platform}:streamerbot`,
    timestamp: 1000,
    type,
    amount,
    user: user(name, platform),
    ...e,
  };
};
const defaults = topGifters.defaultSettings;

test("adds up each user's amount per platform and unit, never mixing units or currencies", () => {
  const boards = leaderboards(
    [
      ev("cheer", "luna", 1000),
      ev("cheer", "luna", 500),
      ev("cheer", "nico", 200),
      ev("giftSub", "luna", 3),
      ev("giftSub", "tano", undefined, { platform: "kick" }),
      ev("giftSub", "tano", 4, { platform: "kick" }),
      ev("tiktokGift", "sofi", 35120, { platform: "tiktok" }),
      ev("superChat", "ana", 5, { platform: "youtube", currency: "USD" }),
      ev("superChat", "ana", 3, { platform: "youtube", currency: "EUR" }),
      ev("donation", "pipe", 10, { platform: "donations", currency: "USD" }),
      // Not support: never ranked.
      ev("raid", "nico", 40),
      ev("like", "sofi", 900, { platform: "tiktok" }),
      ev("cheer", "", 100, { user: undefined }),
    ],
    defaults,
  );
  const flat = boards.map((b) => [b.key, b.rows.map((r) => [r.user.displayName, r.total])]);
  expect(flat).toEqual([
    [
      "twitch:cheer",
      [
        ["luna", 1500],
        ["nico", 200],
      ],
    ],
    ["twitch:giftSub", [["luna", 3]]],
    ["kick:giftSub", [["tano", 5]]],
    ["tiktok:tiktokGift", [["sofi", 35120]]],
    ["youtube:superChat:EUR", [["ana", 3]]],
    ["youtube:superChat:USD", [["ana", 5]]],
    ["donations:donation:USD", [["pipe", 10]]],
  ]);
});

test("filters by platform and keeps the top N per leaderboard", () => {
  const events = [
    ev("cheer", "a", 1),
    ev("cheer", "b", 3),
    ev("cheer", "c", 2),
    ev("kicksGift", "k", 50, { platform: "kick" }),
  ];
  const boards = leaderboards(events, { ...defaults, platforms: ["twitch"], limit: 2 });
  expect(boards.map((b) => b.key)).toEqual(["twitch:cheer"]);
  expect(boards[0]?.rows.map((r) => r.user.displayName)).toEqual(["b", "c"]);
});

test("the session starts at the earliest stream start; earlier events drop out", () => {
  const events = [
    ev("cheer", "old", 900, { timestamp: 10 }),
    ev("cheer", "new", 1, { timestamp: 50 }),
  ];
  expect(leaderboards(events, defaults, 40)[0]?.rows.map((r) => r.user.displayName)).toEqual([
    "new",
  ]);
  // No stream start reported: everything received counts.
  expect(leaderboards(events, defaults, undefined)[0]?.rows).toHaveLength(2);
});

const mount = async (settings: Partial<typeof defaults> = {}) => {
  const core = fakeCore();
  const Top = topGifters.component;
  render(
    <WidgetHostProvider host={core.host}>
      <Top
        instanceId="gifters-1"
        settings={resolveSettings(topGifters, settings)}
        setSettings={() => {}}
      />
    </WidgetHostProvider>,
  );
  await core.open();
  return core;
};

test("shows each leaderboard with rank, user, platform and value with its unit", async () => {
  const core = await mount();
  expect(screen.getByText("No gifts yet this session")).toBeTruthy();
  core.frame("event", ev("tiktokGift", "sofi.gg", 35120, { platform: "tiktok" }));
  core.frame("event", ev("cheer", "luna_vortex", 1500));
  core.frame("event", ev("giftSub", "el_tano_22", 5, { platform: "kick" }));
  core.frame("event", ev("donation", "pipe", 10, { platform: "donations", currency: "USD" }));

  const bits = screen.getByRole("list", { name: "Twitch bits" });
  expect(within(bits).getByRole("listitem").textContent).toMatch(
    /1.*luna_vortex.*Twitch.*1,500 bits/,
  );
  const subs = screen.getByRole("list", { name: "Kick gifted subs" });
  expect(within(subs).getByRole("listitem").textContent).toContain("5 subs");
  const diamonds = screen.getByRole("list", { name: "TikTok diamonds" });
  expect(within(diamonds).getByRole("listitem").textContent).toContain("35,120 diamonds");
  const donations = screen.getByRole("list", { name: "Donations (USD)" });
  expect(within(donations).getByRole("listitem").textContent).toContain("$10.00");
});

test("a new stream start resets the leaderboard", async () => {
  const core = await mount();
  core.frame("event", ev("cheer", "early", 100, { timestamp: 1000 }));
  core.frame("stats", { platform: "twitch", viewers: 1, updatedAt: 3000, startedAt: 2000 });
  expect(screen.getByText("No gifts yet this session")).toBeTruthy();
  core.frame("event", ev("cheer", "late", 100, { timestamp: 2500 }));
  expect(screen.getByText("late")).toBeTruthy();
});

test("every unit has a translated heading and value in every language", async () => {
  const core = await mount();
  core.frame("event", ev("tiktokGift", "a", 2, { platform: "tiktok" }));
  core.frame("event", ev("cheer", "b", 2));
  core.frame("event", ev("giftSub", "c", 2));
  core.frame("event", ev("kicksGift", "d", 2, { platform: "kick" }));
  core.frame("event", ev("giftMembership", "e", 2, { platform: "youtube" }));
  core.frame("event", ev("superChat", "f", 2, { platform: "youtube", currency: "USD" }));
  core.frame("event", ev("donation", "g", 2, { platform: "donations", currency: "EUR" }));
  for (const lng of ["en", "es"] as const) {
    act(() => setLanguage(lng));
    expect(screen.getAllByRole("list")).toHaveLength(7);
    expect(document.body.textContent).not.toMatch(/top-gifters\.|\{\{/);
  }
});

test("the settings form shows translated titles and options", () => {
  act(() => setLanguage("es"));
  render(
    <SettingsForm def={topGifters} title="Top" stored={{}} onSave={() => {}} onCancel={() => {}} />,
  );
  expect(screen.getByRole("group", { name: "Plataformas" })).toBeTruthy();
  expect(screen.getByLabelText("Puestos por ranking")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/top-gifters\.|limit/);
});

test("donations name their payment service instead of the platform", async () => {
  const core = await mount();
  core.frame(
    "event",
    ev("donation", "pipe", 10, { platform: "donations", currency: "USD", service: "kofi" }),
  );
  const row = within(screen.getByRole("list", { name: "Donations (USD)" })).getByRole("listitem");
  expect(row.textContent).toContain("Ko-fi");
  expect(row.textContent).not.toContain("Donations");
});
