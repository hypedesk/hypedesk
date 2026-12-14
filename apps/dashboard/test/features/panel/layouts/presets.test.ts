// SPDX-License-Identifier: AGPL-3.0-only
import { type Layout, validateLayout } from "@hypedesk/widget-sdk/layout";
import { expect, test } from "vitest";
import {
  compactDock,
  gaming,
  moderator,
  presetOf,
  resetToPreset,
} from "../../../../src/features/panel/layouts/presets.ts";

test("a layout id names the preset it was created from (#383)", () => {
  expect(presetOf("gaming")).toBe(gaming);
  expect(presetOf("moderator-mj3k2x1a-ab12cd")).toBe(moderator);
  expect(presetOf("dock-mj3k2x1a-ab12cd")).toBe(compactDock);
  // A plain new id (a copy, an import) or an unknown prefix names none.
  expect(presetOf("mj3k2x1a-ab12cd")).toBeUndefined();
  expect(presetOf("streamer-x")).toBeUndefined();
  expect(presetOf("toString")).toBeUndefined();
});

test("reset restores the preset's contexts and keeps the widget settings (#383)", () => {
  const edited: Layout = {
    name: "My stream",
    widgets: {
      // Same instance and widget as the preset: its settings stay.
      "chat-1": { widget: "core.chat", settings: { platforms: ["twitch"] } },
      // Same instance id but another widget: the preset's widget comes back with its defaults.
      "feed-1": { widget: "core.goals", settings: { x: 1 } },
      // Not in the preset: the preset does not place it, so it goes.
      "clock-1": { widget: "core.clock", settings: {} },
      "send-1": { widget: "core.send-message", settings: { compact: true } },
    },
    contexts: {
      desktop: { root: { tabs: ["clock-1", "chat-1", "send-1", "feed-1"] } },
    },
  };
  const reset = resetToPreset(edited, gaming);
  expect(reset.name).toBe("My stream");
  expect(reset.contexts).toEqual(gaming.contexts);
  expect(Object.keys(reset.widgets).sort()).toEqual(Object.keys(gaming.widgets).sort());
  expect(reset.widgets["chat-1"]).toEqual({
    widget: "core.chat",
    settings: { platforms: ["twitch"] },
  });
  expect(reset.widgets["send-1"]?.settings).toEqual({ compact: true });
  expect(reset.widgets["feed-1"]).toEqual(gaming.widgets["feed-1"]);
  // Instances the user removed come back from the preset.
  expect(reset.widgets["gifters-1"]).toEqual(gaming.widgets["gifters-1"]);
  expect(validateLayout(reset).ok).toBe(true);
});
