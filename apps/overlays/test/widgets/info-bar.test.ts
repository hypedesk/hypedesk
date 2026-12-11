// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { fieldsSchema, widgetManifest } from "@hypedesk/overlay-runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountWidget, WIDGETS_DIR } from "./harness.ts";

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
  it("has a valid manifest and fields", () => {
    const read = (f: string) => JSON.parse(readFileSync(`${WIDGETS_DIR}info-bar/${f}`, "utf8"));
    expect(widgetManifest.parse(read("widget.json")).id).toBe("info-bar");
    expect(fieldsSchema.safeParse(read("fields.json")).success).toBe(true);
  });

  it("shows the name field, else the first channel display name", () => {
    mountWidget("info-bar", { data: { name: "Mine" } }).load({
      channel: { twitch: { displayName: "Chan" } },
    });
    expect($("#name")?.textContent).toBe("Mine");
    mountWidget("info-bar").load({ channel: { kick: { displayName: "Chan" } } });
    expect($("#name")?.textContent).toBe("Chan");
  });

  it("translates the LIVE pill and can hide it", () => {
    mountWidget("info-bar", { lang: "es" }).load();
    expect($("#live")?.textContent).toBe("EN VIVO");
    mountWidget("info-bar", { lang: "en" }).load();
    expect($("#live")?.textContent).toBe("LIVE");
    mountWidget("info-bar", { data: { showLive: false } }).load();
    expect($("#live")?.hidden).toBe(true);
  });

  it("rotates the enabled platform icons", () => {
    vi.useFakeTimers();
    const w = mountWidget("info-bar", {
      data: { showKick: false, showYoutube: false, rotateSeconds: 5 },
    });
    w.load();
    expect($("#platform")?.dataset.platform).toBe("twitch");
    expect($("#platform svg")).not.toBeNull();
    vi.advanceTimersByTime(5_000 + 400);
    expect($("#platform")?.dataset.platform).toBe("tiktok");
    vi.advanceTimersByTime(5_000 + 400);
    expect($("#platform")?.dataset.platform).toBe("twitch");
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

  it("applies settings live", () => {
    const w = mountWidget("info-bar", { data: { name: "Old" } });
    w.load();
    w.receive("hypedesk:settings", { fieldData: { ...w.fieldData, name: "New", showLive: false } });
    expect($("#name")?.textContent).toBe("New");
    expect($("#live")?.hidden).toBe(true);
  });

  it("treats a malicious name as text", () => {
    mountWidget("info-bar", { data: { name: "<img src=x onerror=alert(1)>" } }).load();
    expect(document.querySelectorAll("#name img")).toHaveLength(0);
    expect($("#name")?.textContent).toBe("<img src=x onerror=alert(1)>");
  });
});
