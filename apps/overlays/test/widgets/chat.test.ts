// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { fieldsSchema, widgetManifest } from "@hypedesk/overlay-runtime";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountWidget, WIDGETS_DIR } from "./harness.ts";

const msg = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  platform: "twitch",
  text: `hello ${id}`,
  user: { id: `u${id}`, displayName: `User${id}`, color: "#ff0000", badges: [] },
  fragments: [{ type: "text", text: `hello ${id}` }],
  ...over,
});
const items = () => [...document.querySelectorAll<HTMLElement>("#chat > li")];

afterEach(() => vi.useRealTimers());

describe("chat widget", () => {
  it("has a valid manifest and fields", () => {
    const read = (f: string) => JSON.parse(readFileSync(`${WIDGETS_DIR}chat/${f}`, "utf8"));
    expect(widgetManifest.parse(read("widget.json")).id).toBe("chat");
    expect(fieldsSchema.safeParse(read("fields.json")).success).toBe(true);
  });

  it("renders the messages of onWidgetLoad", () => {
    const w = mountWidget("chat");
    w.load({ messages: [msg("1"), msg("2")] });
    expect(items().map((li) => li.dataset.id)).toEqual(["1", "2"]);
    expect(items()[0]?.dataset.platform).toBe("twitch");
    expect(items()[0]?.dataset.user).toBe("u1");
    expect(items()[0]?.querySelector(".name")?.textContent).toBe("User1");
  });

  it("adds live messages and dedupes by platform and id", () => {
    const w = mountWidget("chat");
    w.load();
    w.receive("hypedesk:message", msg("1"));
    w.receive("hypedesk:message", msg("1"));
    w.receive("hypedesk:message", msg("1", { platform: "kick" }));
    expect(items()).toHaveLength(2);
  });

  it("keeps only maxMessages", () => {
    const w = mountWidget("chat", { data: { maxMessages: 2 } });
    w.load();
    for (const id of ["1", "2", "3"]) w.receive("hypedesk:message", msg(id));
    expect(items().map((li) => li.dataset.id)).toEqual(["2", "3"]);
  });

  it("filters platforms", () => {
    const w = mountWidget("chat", { data: { showKick: false } });
    w.load({ messages: [msg("1"), msg("2", { platform: "kick" })] });
    w.receive("hypedesk:message", msg("3", { platform: "kick" }));
    expect(items().map((li) => li.dataset.id)).toEqual(["1"]);
  });

  it("deletes a message and all messages of a user", () => {
    const w = mountWidget("chat");
    w.load({
      messages: [
        msg("1"),
        msg("2"),
        msg("3", { user: { id: "u1", displayName: "x", badges: [] } }),
      ],
    });
    w.receive("delete-message", { msgId: "2" });
    expect(items().map((li) => li.dataset.id)).toEqual(["1", "3"]);
    w.receive("delete-messages", { userId: "u1" });
    expect(items()).toHaveLength(0);
  });

  it("renders emotes and mentions, https only", () => {
    const w = mountWidget("chat");
    w.load({
      messages: [
        msg("1", {
          fragments: [
            { type: "emote", name: "Kappa", imageUrl: "https://x.test/k.png", provider: "native" },
            { type: "emote", name: "Bad", imageUrl: "javascript:alert(1)", provider: "native" },
            { type: "mention", login: "bob" },
          ],
        }),
      ],
    });
    const li = items()[0] as HTMLElement;
    const imgs = li.querySelectorAll("img.emote");
    expect(imgs).toHaveLength(1);
    expect(imgs[0]?.getAttribute("alt")).toBe("Kappa");
    expect(li.textContent).toContain("@bob");
    expect(li.textContent).toContain("Bad");
  });

  it("shows badges (https only) and name colors when enabled", () => {
    const badges = [
      { id: "mod", label: "Mod", imageUrl: "https://x.test/b.png" },
      { id: "x", label: "X", imageUrl: "http://x.test/b.png" },
    ];
    const m = msg("1", { user: { id: "u", displayName: "A", color: "#00ff00", badges } });
    const on = mountWidget("chat", { data: { useNameColors: true } });
    on.load({ messages: [m] });
    expect(document.querySelectorAll("img.badge")).toHaveLength(1);
    expect(document.querySelector<HTMLElement>(".name")?.style.color).not.toBe("");
    const off = mountWidget("chat", { data: { showBadges: false } });
    off.load({ messages: [m] });
    expect(document.querySelectorAll("img.badge")).toHaveLength(0);
    expect(document.querySelector<HTMLElement>(".name")?.style.color).toBe("");
  });

  it("treats a malicious name as text", () => {
    const w = mountWidget("chat");
    const evil = "<img src=x onerror=alert(1)>";
    w.load({
      messages: [
        msg("1", {
          user: { id: "u", displayName: evil, badges: [] },
          fragments: [{ type: "text", text: evil }],
        }),
      ],
    });
    expect(document.querySelectorAll("#chat img")).toHaveLength(0);
    expect(document.querySelector(".name")?.textContent).toBe(evil);
  });

  it("fades and removes messages after hideAfter seconds", () => {
    vi.useFakeTimers();
    const w = mountWidget("chat", { data: { hideAfter: 10 } });
    w.load();
    w.receive("hypedesk:message", msg("1"));
    vi.advanceTimersByTime(9_000);
    expect(items()).toHaveLength(1);
    vi.advanceTimersByTime(1_100);
    expect(items()[0]?.classList.contains("fade")).toBe(true);
    vi.advanceTimersByTime(500);
    expect(items()).toHaveLength(0);
  });

  it("re-applies settings live", () => {
    const w = mountWidget("chat");
    w.load({ messages: [msg("1"), msg("2"), msg("3", { platform: "kick" })] });
    w.receive("hypedesk:settings", {
      fieldData: { ...w.fieldData, maxMessages: 1, fontSize: 30, showKick: false },
    });
    expect(items()).toHaveLength(1);
    expect(items()[0]?.dataset.id).toBe("2");
    expect(document.getElementById("chat")?.style.fontSize).toBe("30px");
  });
});
