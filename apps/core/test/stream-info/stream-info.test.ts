// SPDX-License-Identifier: AGPL-3.0-only
import type { StreamInfo, StreamInfoUpdate } from "@hypedesk/shared";
import { describe, expect, test } from "vitest";
import { createStreamInfo } from "../../src/stream-info/index.ts";

function setup(initial?: StreamInfo) {
  let push: (i: StreamInfoUpdate) => void = () => {};
  const bus = {
    onStreamInfo: (cb: typeof push) => {
      push = cb;
      return () => {
        push = () => {};
      };
    },
  };
  const changes: StreamInfo[] = [];
  const info = createStreamInfo({ bus, initial, onChange: (s) => changes.push(s) });
  return { info, changes, push: (i: StreamInfoUpdate) => push(i) };
}

describe("stream info (#311)", () => {
  test("starts empty with Twitch as the main platform", () => {
    expect(setup().info.state()).toEqual({ mainPlatform: "twitch", platforms: {} });
  });

  test("the main platform's category and title win over a more recent other one", () => {
    const { info, push } = setup();
    push({ platform: "twitch", category: "Celeste", title: "Any%", updatedAt: 1 });
    push({ platform: "kick", category: "Just Chatting", title: "Kick title", updatedAt: 2 });
    expect(info.state()).toMatchObject({ game: "Celeste", title: "Any%" });
    info.setMain("kick");
    expect(info.state()).toMatchObject({ game: "Just Chatting", title: "Kick title" });
  });

  test("without the main platform's values, the most recent other platform's are used", () => {
    const { info, push } = setup();
    push({ platform: "kick", category: "Hades", updatedAt: 1 });
    push({ platform: "tiktok", category: "Celeste", title: "TikTok live", updatedAt: 2 });
    expect(info.state()).toMatchObject({ game: "Celeste", title: "TikTok live" });
    push({ platform: "twitch", title: "Twitch title", updatedAt: 3 });
    // Per field: the main platform has a title but no category yet.
    expect(info.state()).toMatchObject({ game: "Celeste", title: "Twitch title" });
  });

  test("an update keeps the fields it does not carry", () => {
    const { info, push } = setup();
    push({ platform: "twitch", category: "Celeste", title: "Any%", updatedAt: 1 });
    push({ platform: "twitch", title: "100%", updatedAt: 2 });
    expect(info.state().platforms.twitch).toEqual({
      category: "Celeste",
      title: "100%",
      updatedAt: 2,
    });
  });

  test("the manual override wins per field until cleared", () => {
    const { info, push } = setup();
    push({ platform: "twitch", category: "Celeste", title: "Any%", updatedAt: 1 });
    info.setOverride({ game: "Hollow Knight" });
    expect(info.state()).toMatchObject({ game: "Hollow Knight", title: "Any%" });
    info.setOverride(undefined);
    expect(info.state()).toMatchObject({ game: "Celeste", title: "Any%" });
    expect(info.state().override).toBeUndefined();
  });

  test("ignores platforms that have no game (YouTube, donations)", () => {
    const { info, push, changes } = setup();
    push({ platform: "youtube", category: "Gaming", updatedAt: 1 });
    expect(info.state().game).toBeUndefined();
    expect(changes).toEqual([]);
  });

  test("reports every change, but not an update that changes nothing", () => {
    const { info, push, changes } = setup();
    push({ platform: "twitch", category: "Celeste", updatedAt: 1 });
    push({ platform: "twitch", category: "Celeste", updatedAt: 2 });
    info.setMain("tiktok");
    expect(changes.map((c) => [c.mainPlatform, c.game])).toEqual([
      ["twitch", "Celeste"],
      ["tiktok", "Celeste"],
    ]);
  });

  test("restores a saved state and stops listening on close", () => {
    const { info, push, changes } = setup({
      mainPlatform: "kick",
      override: { title: "Saved" },
      platforms: { kick: { category: "Hades", updatedAt: 1 } },
    });
    expect(info.state()).toMatchObject({ game: "Hades", title: "Saved", mainPlatform: "kick" });
    info.close();
    push({ platform: "kick", category: "Celeste", updatedAt: 2 });
    expect(changes).toEqual([]);
  });
});
