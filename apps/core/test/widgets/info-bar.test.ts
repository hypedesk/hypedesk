// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountWidget } from "./harness.ts";

const goal = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Goal ${id}`,
  metric: "follows",
  platforms: [],
  target: 100,
  current: 25,
  active: true,
  ...over,
});
const $ = (s: string) => document.querySelector<HTMLElement>(s);
const session = (extra: Record<string, unknown> = {}) => ({
  totals: {},
  top: {},
  viewers: {},
  goals: [],
  ...extra,
});
const info = (game?: string) => ({ game, mainPlatform: "twitch", platforms: {} });

afterEach(() => vi.useRealTimers());

describe("info-bar widget", () => {
  it("shows the name field, else the first channel display name", () => {
    mountWidget("info-bar", { data: { name: "Mine" } }).load({
      channel: { twitch: { displayName: "Chan" } },
    });
    expect($("#name")?.textContent).toBe("Mine");
    mountWidget("info-bar").load({ channel: { kick: { displayName: "Chan" } } });
    expect($("#name")?.textContent).toBe("Chan");
  });

  it("shows the resolved game and follows live stream info", () => {
    const w = mountWidget("info-bar");
    w.load({ session: session({ streamInfo: info("Tetris") }) });
    expect($("#game")?.textContent).toBe("Tetris");
    w.receive("hypedesk:streamInfo", info("Chess"));
    expect($("#game")?.textContent).toBe("Chess");
    w.emit("onSessionUpdate", { session: session({ streamInfo: info() }) });
    expect($("#game")?.hidden).toBe(true);
  });

  it("shows the first active goal with a progress bar, hides it when none", () => {
    const w = mountWidget("info-bar", { lang: "en" });
    w.load({ session: session({ goals: [goal("a", { active: false }), goal("b")] }) });
    expect($("#goal")?.hidden).toBe(false);
    expect($("#goal-text")?.textContent).toBe("Goal b 25/100");
    expect($(".fill")?.style.width).toBe("25%");
    w.receive("hypedesk:goals", [goal("c", { current: 150 })]);
    expect($(".fill")?.style.width).toBe("100%");
    w.receive("hypedesk:goals", []);
    expect($("#goal")?.hidden).toBe(true);
  });

  it("picks the goal named by goalId", () => {
    const w = mountWidget("info-bar", { data: { goalId: "z" } });
    w.load({ session: session({ goals: [goal("a"), goal("z", { title: "Zed" })] }) });
    expect($("#goal-text")?.textContent).toContain("Zed");
  });

  it("treats a malicious name as text", () => {
    mountWidget("info-bar", { data: { name: "<img src=x onerror=alert(1)>" } }).load();
    expect(document.querySelectorAll("#name img")).toHaveLength(0);
    expect($("#name")?.textContent).toBe("<img src=x onerror=alert(1)>");
  });
});
