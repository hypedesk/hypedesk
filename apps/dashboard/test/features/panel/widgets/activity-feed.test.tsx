// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import {
  resolveSettings,
  type StreamEvent,
  streamEventTypeValues,
  WidgetHostProvider,
} from "@hypedesk/widget-sdk";
import { act, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { SettingsForm } from "../../../../src/features/panel/WidgetSettingsForm.tsx";
import {
  activityFeed,
  shows,
} from "../../../../src/features/panel/widgets/activity-feed/index.tsx";
import { setLanguage } from "../../../../src/lib/i18n.ts";
import { fakeCore } from "../../../support/fake-core.ts";

const user = (displayName: string, platform: StreamEvent["platform"] = "twitch") => ({
  platform,
  id: displayName,
  login: displayName,
  displayName,
  badges: [],
  roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
});
let n = 0;
const ev = (e: Partial<StreamEvent> & Pick<StreamEvent, "type">): StreamEvent => ({
  id: `twitch:${++n}`,
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  timestamp: 1,
  user: user("viewer_1"),
  ...e,
});
const defaults = activityFeed.defaultSettings;

const mount = async (settings: Partial<typeof defaults> = {}) => {
  const core = fakeCore();
  const Feed = activityFeed.component;
  render(
    <WidgetHostProvider host={core.host}>
      <Feed
        instanceId="feed-1"
        settings={resolveSettings(activityFeed, settings)}
        setSettings={() => {}}
      />
    </WidgetHostProvider>,
  );
  await core.open();
  return (e: StreamEvent) => core.frame("event", e);
};
const rows = () => within(screen.getByRole("log")).queryAllByRole("listitem");

test("the defaults show every type on every platform, with no minimum", () => {
  for (const type of streamEventTypeValues)
    expect(shows(ev({ type, amount: 0 }), defaults)).toBe(true);
  expect(shows(ev({ type: "donation", platform: "donations" }), defaults)).toBe(true);
});

test("filters by event type and platform", () => {
  const s = { ...defaults, types: ["cheer" as const], platforms: ["kick" as const] };
  expect(shows(ev({ type: "cheer", platform: "kick" }), s)).toBe(true);
  expect(shows(ev({ type: "cheer", platform: "twitch" }), s)).toBe(false);
  expect(shows(ev({ type: "follow", platform: "kick" }), s)).toBe(false);
});

test("minimum amounts apply per unit: bits, diamonds, Kicks and money", () => {
  const s = { ...defaults, minBits: 100, minDiamonds: 50, minKicks: 10, minMoney: 5 };
  expect(shows(ev({ type: "cheer", amount: 99 }), s)).toBe(false);
  expect(shows(ev({ type: "cheer", amount: 100 }), s)).toBe(true);
  expect(shows(ev({ type: "tiktokGift", amount: 49 }), s)).toBe(false);
  expect(shows(ev({ type: "kicksGift", amount: 9 }), s)).toBe(false);
  expect(shows(ev({ type: "superChat", amount: 4.99, currency: "USD" }), s)).toBe(false);
  expect(shows(ev({ type: "donation", amount: 5, currency: "EUR" }), s)).toBe(true);
  // No unit, no minimum: a 1-viewer raid and a single like still show.
  expect(shows(ev({ type: "raid", amount: 1 }), s)).toBe(true);
  expect(shows(ev({ type: "like", amount: 1 }), s)).toBe(true);
});

test("events show newest first, with actor, platform, text and amount", async () => {
  const push = await mount();
  push(ev({ type: "cheer", amount: 1000, user: user("luna_vortex") }));
  push(ev({ type: "raid", amount: 40, user: user("nico_plays") }));
  push(
    ev({
      type: "tiktokGift",
      platform: "tiktok",
      amount: 34999,
      giftName: "Universe",
      user: user("sofi.gg", "tiktok"),
    }),
  );
  const [first, second, third] = rows().map((r) => r.textContent);
  expect(first).toContain("sofi.gg");
  expect(first).toContain("TikTok");
  expect(first).toContain("Sent Universe");
  expect(first).toContain("34,999 diamonds");
  // The value column has units, and repeats no count from the text (#525).
  expect(second).toMatch(/Raid with 40 viewers$/);
  expect(third).toContain("Cheer: 1,000 bits");
});

test("donations show the payment service and the message", async () => {
  const push = await mount();
  push(
    ev({
      type: "donation",
      platform: "donations",
      service: "kofi",
      amount: 5,
      currency: "USD",
      user: user("pipe_fps", "donations"),
      message: "let's go",
    }),
  );
  // StreamEvent.service (BRIEF v15) is the only source: a donor badge no longer names the service.
  push(
    ev({
      type: "donation",
      platform: "donations",
      amount: 3,
      currency: "EUR",
      user: { ...user("anon", "donations"), badges: [{ id: "x", label: "Badge" }] },
    }),
  );
  const [noService, kofi] = rows().map((r) => r.textContent);
  expect(kofi).toContain("Ko-fi");
  expect(kofi).not.toContain("Donations");
  expect(kofi).toContain("$5.00");
  expect(kofi).toContain("let's go");
  expect(noService).not.toContain("Badge");
  expect(noService).toContain("€3.00");
});

test("channel point redemptions show the reward, its cost in points and the input (#203)", async () => {
  const push = await mount();
  push(ev({ type: "redemption", amount: 100, reward: { id: "rw1", title: "Hydrate" } }));
  push(
    ev({
      type: "redemption",
      amount: 1,
      reward: { id: "rw2", title: "Song request" },
      message: "lofi please",
    }),
  );
  const [song, hydrate] = rows().map((r) => r.textContent);
  expect(hydrate).toContain("Redeemed Hydrate (100 points)");
  expect(song).toContain("Redeemed Song request (1 point): “lofi please”");
  act(() => setLanguage("es"));
  expect(rows()[1]?.textContent).toContain("Canjeó Hydrate (100 puntos)");
});

test("filtered out events are not shown, and an empty feed says so", async () => {
  const push = await mount({ types: ["donation"] });
  expect(screen.getByText("No activity yet")).toBeTruthy();
  push(ev({ type: "follow" }));
  expect(rows()).toHaveLength(0);
});

test("hidden events do not push the shown ones out of the feed (#517)", async () => {
  const push = await mount({ types: defaults.types.filter((type) => type !== "like") });
  push(ev({ type: "follow", user: user("luna") }));
  // One render per batch: one per event took over 5 s on the Windows CI.
  act(() => {
    for (let i = 0; i < 700; i++) push(ev({ type: "like", platform: "tiktok" }));
  });
  expect(rows().map((r) => r.textContent)).toEqual([expect.stringContaining("luna")]);
  act(() => {
    for (let i = 0; i < 250; i++) push(ev({ type: "follow" }));
  });
  expect(rows()).toHaveLength(200);
});

test("every event type has a translated text in every language", async () => {
  const push = await mount();
  for (const type of streamEventTypeValues) push(ev({ type, amount: 2, giftName: "Rose" }));
  for (const lng of ["en", "es"] as const) {
    act(() => setLanguage(lng));
    for (const row of rows()) expect(row.textContent).not.toMatch(/activity-feed\.|\{\{/);
  }
  expect(rows()).toHaveLength(streamEventTypeValues.length);
});

test("the settings form shows translated titles, descriptions and options", () => {
  act(() => setLanguage("es"));
  render(
    <SettingsForm
      def={activityFeed}
      title="Actividad"
      stored={{}}
      onSave={() => {}}
      onCancel={() => {}}
    />,
  );
  expect(screen.getByRole("group", { name: "Tipos de evento" })).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Regalo de TikTok" })).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Donaciones" })).toBeTruthy();
  expect(screen.getByLabelText("Mínimo de bits")).toBeTruthy();
  // No internal names: every field and option label is translated.
  expect(document.body.textContent).not.toMatch(/minBits|tiktokGift|giftSub|activity-feed\./);
});
