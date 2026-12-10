// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from "node:fs";
import { AssetPack, type PackTemplate, pickTemplate, resolveLayout } from "@hypedesk/shared";
import { expect, test } from "vitest";

const example = JSON.parse(
  readFileSync(new URL("../../../packs/example/pack.json", import.meta.url), "utf8"), // boundary-ok: the repo's example asset pack is test data, not a package
);

test("the example pack in the repo is a valid manifest", () => {
  expect(AssetPack.safeParse(example).success).toBe(true);
});

test("a minimal manifest needs a name and alert templates", () => {
  expect(AssetPack.safeParse({ name: "Mini", alerts: [{ type: "follow" }] }).success).toBe(true);
  expect(AssetPack.safeParse({ alerts: [] }).success).toBe(false);
  expect(AssetPack.safeParse({ name: "x", alerts: [{ type: "nope" }] }).success).toBe(false);
});

test.each([
  "../secret.webm",
  "a/../../b.png",
  "/etc/passwd",
  "C:/Windows/x.png",
  "a\\b.png",
  "https://evil.test/a.webm",
  "//evil.test/a.png",
  "a.exe",
  "a.svg",
  "a.html",
  "",
])("rejects the media path %j", (media) => {
  expect(AssetPack.safeParse({ name: "x", alerts: [{ type: "follow", media }] }).success).toBe(
    false,
  );
});

test("accepts relative media paths with allowed types", () => {
  const ok = AssetPack.safeParse({
    name: "x",
    fonts: [{ family: "Pack Sans", file: "fonts/sans.woff2" }],
    alerts: [{ type: "follow", media: "alerts/Follow Alert.WEBM", sound: "s/ding.ogg" }],
  });
  expect(ok.success).toBe(true);
});

test("rejects font families that could break out of CSS", () => {
  expect(
    AssetPack.safeParse({
      name: "x",
      fonts: [{ family: 'a"; } body { x', file: "a.woff2" }],
      alerts: [],
    }).success,
  ).toBe(false);
});

const t = (o: Partial<PackTemplate>) => ({ type: "tiktokGift", ...o }) as PackTemplate;
const gift = (amount?: number, platform = "tiktok") => ({ type: "tiktokGift", platform, amount });

test("picks the amount tier for TikTok gifts", () => {
  const small = t({ maxAmount: 99, media: "small.webm" });
  const mid = t({ minAmount: 100, maxAmount: 999, media: "mid.webm" });
  const big = t({ minAmount: 1000, media: "big.webm" });
  const tiers = [small, mid, big];
  expect(pickTemplate(tiers, gift(1))).toBe(small);
  expect(pickTemplate(tiers, gift(99))).toBe(small);
  expect(pickTemplate(tiers, gift(100))).toBe(mid);
  expect(pickTemplate(tiers, gift(5000))).toBe(big);
  // No amount counts as 1.
  expect(pickTemplate(tiers, gift())).toBe(small);
});

test("prefers a platform-specific template over a generic one, then the first match", () => {
  const any = { type: "follow", media: "a.png" } as PackTemplate;
  const kick = { type: "follow", platform: "kick", media: "k.png" } as PackTemplate;
  const twice = { type: "follow", media: "b.png" } as PackTemplate;
  expect(pickTemplate([any, kick, twice], { type: "follow", platform: "kick" })).toBe(kick);
  expect(pickTemplate([any, kick, twice], { type: "follow", platform: "twitch" })).toBe(any);
});

test("no match gives undefined (the overlay falls back to text)", () => {
  expect(pickTemplate([t({ minAmount: 10 })], gift(5))).toBeUndefined();
  expect(pickTemplate([t({ platform: "twitch" })], gift(5))).toBeUndefined();
  expect(pickTemplate([], { type: "raid", platform: "twitch" })).toBeUndefined();
});

test("resolves the layout per canvas: canvas layout over the template over the defaults", () => {
  const tpl = {
    type: "follow",
    media: "h.webm",
    volume: 0.5,
    horizontal: { x: 80, y: 20 },
    vertical: { media: "v.webm", width: 60 },
  } as PackTemplate;
  expect(resolveLayout(tpl, "h")).toMatchObject({ media: "h.webm", volume: 0.5, x: 80, y: 20 });
  const v = resolveLayout(tpl, "v");
  expect(v).toMatchObject({ media: "v.webm", volume: 0.5, width: 60 });
  // The vertical default sits inside TikTok's safe zone: below the top bar, above the comments,
  // left of the right-hand buttons.
  expect(v.y).toBeGreaterThanOrEqual(16);
  expect(v.y).toBeLessThanOrEqual(65);
  expect(v.x + v.width / 2).toBeLessThanOrEqual(82);
  expect(v.x - v.width / 2).toBeGreaterThanOrEqual(6);
});
