// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// The official Alert Box (#312): variations as fields, picked per event type, platform and amount.
import { readFileSync } from "node:fs";
import { fieldsSchema, widgetManifest } from "@hypedesk/overlay-runtime";
import { StreamEventType } from "@hypedesk/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountWidget, WIDGETS_DIR } from "./harness.ts";

const read = (f: string) => JSON.parse(readFileSync(`${WIDGETS_DIR}alert-box/${f}`, "utf8"));
const SLOT_FIELDS = [
  "enabled",
  "type",
  "platform",
  "minAmount",
  "maxAmount",
  "video",
  "image",
  "sound",
  "volume",
  "line1",
  "line2",
  "font",
  "fontFile",
  "fontSize",
  "textY",
  "duration",
  "in",
  "out",
];

let n = 0;
const alert = (e: Record<string, unknown> = {}) => ({
  id: `a${++n}`,
  event: {
    id: `e${n}`,
    platform: "twitch",
    sourceId: "test",
    type: "follow",
    user: { displayName: "HypeDesk" },
    timestamp: n,
    ...e,
  },
});
const box = () => document.querySelector<HTMLElement>("#alert > .alert");
const lines = () => [...document.querySelectorAll(".line")].map((l) => l.textContent);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("alert-box fields", () => {
  const fields = read("fields.json");

  it("has a valid manifest and fields", () => {
    expect(widgetManifest.parse(read("widget.json")).id).toBe("alert-box");
    expect(fieldsSchema.safeParse(fields).success).toBe(true);
  });

  it("has numbered variations with every field, grouped per variation (contract with #313)", () => {
    const slots = Object.keys(fields).filter((k) => /^alert\d+_type$/.test(k));
    expect(slots.length).toBeGreaterThanOrEqual(16);
    for (let i = 1; i <= slots.length; i++)
      for (const f of SLOT_FIELDS) {
        expect(fields[`alert${i}_${f}`], `alert${i}_${f}`).toBeDefined();
        expect(fields[`alert${i}_${f}`].group).toBe(`Alert ${i}`);
      }
    expect(Object.keys(fields.alert1_type.options).sort()).toEqual(
      [...StreamEventType.options].sort(),
    );
    expect(fields.alert1_fontFile.type).toBe("font-input");
  });

  it("covers every event type by default, with TikTok gifts in three diamond tiers", () => {
    const types = Object.keys(fields)
      .filter((k) => /^alert\d+_type$/.test(k) && fields[k.replace("type", "enabled")].value)
      .map((k) => fields[k].value);
    expect(new Set(types)).toEqual(new Set(StreamEventType.options));
    expect(types.filter((t) => t === "tiktokGift")).toHaveLength(3);
  });
});

describe("alert-box", () => {
  it("shows the matching variation's media, sound and translated default text", () => {
    const w = mountWidget("alert-box", { lang: "es" });
    w.load();
    w.receive("hypedesk:alert", alert());
    expect(box()?.dataset.variation).toBe("1");
    expect(box()?.querySelector("img")?.getAttribute("src")).toBe("assets/star.png");
    const audio = box()?.querySelector("audio");
    expect(audio?.getAttribute("src")).toBe("assets/chime.wav");
    expect(audio?.volume).toBeCloseTo((w.fieldData.alert1_volume as number) / 100);
    expect(lines()).toEqual(["¡HypeDesk te sigue!"]);
  });

  it("picks TikTok gift tiers by diamonds", () => {
    const w = mountWidget("alert-box");
    w.load();
    const tiers = [50, 500, 5000].map((amount) => {
      w.receive(
        "hypedesk:alert",
        alert({ platform: "tiktok", type: "tiktokGift", amount, giftName: "Rose" }),
      );
      return box()?.dataset.variation;
    });
    expect(new Set(tiers).size).toBe(3);
    expect(lines()[0]).toBe("HypeDesk sent Rose (5,000 diamonds)!");
  });

  it("an earlier variation for one platform wins over a later one for all", () => {
    const w = mountWidget("alert-box", {
      data: {
        alert1_platform: "kick",
        alert1_line1: "kick follow",
        alert18_enabled: true,
        alert18_type: "follow",
        alert18_line1: "any follow",
      },
    });
    w.load();
    w.receive("hypedesk:alert", alert({ platform: "kick" }));
    expect(lines()).toEqual(["kick follow"]);
    w.receive("hypedesk:alert", alert({ platform: "twitch" }));
    expect(lines()).toEqual(["any follow"]);
  });

  it("fills placeholders as text and highlights them", () => {
    const w = mountWidget("alert-box", {
      data: {
        alert4_line1: "{user} → {recipient}",
        alert4_line2: "{message} {reward} {giftName} {amount}",
      },
    });
    w.load();
    w.receive(
      "hypedesk:alert",
      alert({
        type: "giftSub",
        amount: 1,
        user: { displayName: "<img src=x onerror=alert(1)>" },
        recipient: { displayName: "Lucky" },
        message: "hi",
      }),
    );
    expect(lines()).toEqual(["<img src=x onerror=alert(1)> → Lucky", "hi a reward a gift 1"]);
    expect(box()?.querySelector(".text img")).toBeNull();
    expect(box()?.querySelector(".token-user")?.textContent).toBe("<img src=x onerror=alert(1)>");
  });

  it("formats money with its currency", () => {
    const w = mountWidget("alert-box");
    w.load();
    w.receive(
      "hypedesk:alert",
      alert({ platform: "donations", type: "donation", amount: 5, currency: "USD" }),
    );
    expect(lines()[0]).toBe("HypeDesk donated $5.00!");
  });

  it("stays for its duration, plays the out animation, then releases the queue", () => {
    const w = mountWidget("alert-box", { data: { alert1_duration: 4 } });
    w.load();
    w.receive("hypedesk:alert", alert());
    vi.advanceTimersByTime(3_900);
    expect(box()?.classList.contains("out")).toBe(false);
    vi.advanceTimersByTime(200);
    expect(box()?.classList.contains("out")).toBe(true);
    expect(w.hypedesk.resumeQueue).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    expect(box()).toBeNull();
    expect(w.hypedesk.resumeQueue).toHaveBeenCalledTimes(1);
  });

  it("a video without a duration stays until it ends, with the variation's volume", () => {
    const w = mountWidget("alert-box", {
      data: { alert1_video: "/library/pack/Follow.webm", alert1_volume: 30, alert1_sound: "" },
    });
    w.load();
    w.receive("hypedesk:alert", alert());
    const video = box()?.querySelector("video") as HTMLVideoElement;
    expect(video.getAttribute("src")).toBe("/library/pack/Follow.webm");
    expect(video.volume).toBeCloseTo(0.3);
    expect(box()?.querySelector("img")).toBeNull();
    vi.advanceTimersByTime(20_000);
    expect(box()?.classList.contains("out")).toBe(false);
    video.dispatchEvent(new Event("ended"));
    vi.advanceTimersByTime(600);
    expect(box()).toBeNull();
    expect(w.hypedesk.resumeQueue).toHaveBeenCalledTimes(1);
  });

  it("never holds the queue past widgetDuration, even if the video never ends", () => {
    const w = mountWidget("alert-box", {
      data: { alert1_video: "assets/x.webm", widgetDuration: 10 },
    });
    w.load();
    w.receive("hypedesk:alert", alert());
    vi.advanceTimersByTime(10_600);
    expect(box()).toBeNull();
    expect(w.hypedesk.resumeQueue).toHaveBeenCalledTimes(1);
  });

  it("releases the queue at once when no variation matches", () => {
    const w = mountWidget("alert-box", { data: { alert1_enabled: false } });
    w.load();
    w.receive("hypedesk:alert", alert());
    expect(box()).toBeNull();
    expect(w.hypedesk.resumeQueue).toHaveBeenCalledTimes(1);
  });

  it("clears on event:skip without releasing (the core already moved on)", () => {
    const w = mountWidget("alert-box");
    w.load();
    w.receive("hypedesk:alert", alert());
    w.receive("event:skip", {});
    expect(box()).toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(w.hypedesk.resumeQueue).not.toHaveBeenCalled();
  });

  it("a new alert replaces the one on screen", () => {
    const w = mountWidget("alert-box");
    w.load();
    w.receive("hypedesk:alert", alert());
    w.receive("hypedesk:alert", alert({ type: "raid", amount: 3 }));
    expect(document.querySelectorAll("#alert > .alert")).toHaveLength(1);
    expect(lines()).toEqual(["HypeDesk is raiding with 3 viewers!"]);
  });

  it("uses the variation's font and font file, else the global ones", () => {
    const w = mountWidget("alert-box", {
      data: {
        font: "Global Font",
        alert1_fontFile: "/library/pack/Title.otf",
        alert1_fontSize: 64,
        alert1_in: "zoom",
        alert1_textY: 30,
      },
    });
    w.load();
    expect(document.getElementById("alert-fonts")?.textContent).toContain(
      'url("/library/pack/Title.otf")',
    );
    w.receive("hypedesk:alert", alert());
    const text = box()?.querySelector<HTMLElement>(".text");
    expect(text?.style.fontFamily).toContain("hd-font-");
    expect(text?.style.fontSize).toBe("64px");
    expect(text?.style.top).toBe("30%");
    expect(box()?.dataset.in).toBe("zoom");
    w.receive("hypedesk:alert", alert({ type: "raid", amount: 2 }));
    expect(box()?.querySelector<HTMLElement>(".text")?.style.fontFamily).toContain("Global Font");
  });

  it("applies settings changed live", () => {
    const w = mountWidget("alert-box");
    w.load();
    w.receive("hypedesk:settings", {
      fieldData: { ...w.fieldData, alert1_line1: "new text {user}" },
    });
    w.receive("hypedesk:alert", alert());
    expect(lines()).toEqual(["new text HypeDesk"]);
  });
});
