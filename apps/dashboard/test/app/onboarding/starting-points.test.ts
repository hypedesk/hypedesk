// SPDX-License-Identifier: AGPL-3.0-only
import { validateLayout } from "@hypedesk/widget-sdk/layout";
import { expect, test } from "vitest";
import {
  pickWidgets,
  STARTING_POINTS,
  startupSelection,
  widgetsOf,
} from "../../../src/app/onboarding/starting-points.ts";

test("every starting point is a valid layout, except Blank which has none", () => {
  expect(STARTING_POINTS.map((p) => p.id)).toEqual([
    "streamer",
    "moderator",
    "dock",
    "mobile",
    "blank",
  ]);
  for (const p of STARTING_POINTS) {
    if (p.id === "blank") expect(p.layout).toBeNull();
    else expect(validateLayout(p.layout).ok).toBe(true);
  }
});

test("dropping widgets prunes every context and collapses empty groups", () => {
  const streamer = STARTING_POINTS[0]?.layout ?? null;
  const picked = pickWidgets(streamer, ["core.chat", "core.send-message"]);
  expect(validateLayout(picked).ok).toBe(true);
  expect(Object.keys(picked?.widgets ?? {})).toEqual(["chat-1", "send-1"]);
  expect(picked?.contexts.desktop.root).toEqual({
    split: "column",
    children: [
      { size: 0.8, tabs: ["chat-1"] },
      { size: 0.2, tabs: ["send-1"] },
    ],
  });
  // Dock: the active tab left with its group.
  expect(picked?.contexts.dock?.root).toEqual({
    split: "column",
    children: [
      { size: 0.48, tabs: ["chat-1"] },
      { size: 0.22, tabs: ["send-1"] },
    ],
  });
});

test("added widgets get their own group on desktop; Blank builds a row from scratch", () => {
  const dock = STARTING_POINTS[2]?.layout ?? null;
  const picked = pickWidgets(dock, [...widgetsOf(dock), "core.top-gifters"]);
  expect(validateLayout(picked).ok).toBe(true);
  expect(picked?.widgets["top-gifters-1"]).toEqual({ widget: "core.top-gifters", settings: {} });
  expect(JSON.stringify(picked?.contexts.desktop)).toContain('"tabs":["top-gifters-1"]');

  const blank = pickWidgets(null, ["core.chat", "core.activity-feed"]);
  expect(validateLayout(blank).ok).toBe(true);
  expect(blank?.contexts.desktop.root).toEqual({
    split: "row",
    children: [
      { size: 0.5, tabs: ["chat-1"] },
      { size: 0.5, tabs: ["activity-feed-1"] },
    ],
  });
  expect(pickWidgets(null, [])).toBeNull();
});

test("platforms pick the startup sources, keeping the ones that are not platforms", () => {
  const available = [
    "twitch:streamerbot",
    "kick:streamerbot",
    "donations:streamerbot",
    "tiktok:tikfinity",
  ];
  expect(
    startupSelection(["twitch:streamerbot", "donations:streamerbot"], available, [
      "kick",
      "tiktok",
      "youtube",
    ]),
  ).toEqual(["donations:streamerbot", "kick:streamerbot", "tiktok:tikfinity"]);
});
