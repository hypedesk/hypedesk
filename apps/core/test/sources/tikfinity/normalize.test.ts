// SPDX-License-Identifier: AGPL-3.0-only
// TikFinity fixtures recorded in a real TikTok LIVE (#94, spikes/tikfinity). Gifts were not recorded yet: the
// `gift*.json` fixtures are `"_synthetic": true`, TikFinity's flat format plus tiktok-live-connector v1 gift fields.
import { fileURLToPath } from "node:url";
import { testFixtures } from "@hypedesk/shared/testing";
import { describe, expect, it } from "vitest";
import { normalize } from "../../../src/sources/tikfinity/normalize.ts";

describe("tikfinity fixtures", () => {
  // A fixed receive time keeps the ViewerStats snapshot stable (roomUser has no createTime).
  testFixtures(fileURLToPath(new URL("./fixtures", import.meta.url)), (p) => normalize(p, 0));
});

describe("normalize", () => {
  const user = { userId: "1", uniqueId: "v1", nickname: "V1", msgId: "9", createTime: "1000" };

  it("emits a streakable gift only at the end of the streak, diamonds × repeatCount", () => {
    const gift = { ...user, giftType: 1, diamondCount: 5, giftName: "Rose", repeatCount: 4 };
    expect(normalize({ event: "gift", data: { ...gift, repeatEnd: false } })).toEqual([]);
    const [e] = normalize({ event: "gift", data: { ...gift, repeatEnd: true } });
    expect(e).toMatchObject({ id: "tiktok:9", type: "tiktokGift", amount: 20, giftName: "Rose" });
  });

  it("reads the nested gift shape too (tiktok-live-connector v2)", () => {
    const data = { ...user, repeatEnd: 1, repeatCount: 2, gift: { type: 1, diamondCount: 10 } };
    expect(normalize({ event: "gift", data })[0]).toMatchObject({ amount: 20 });
  });

  it("ignores unknown or malformed frames", () => {
    expect(normalize("nope")).toEqual([]);
    expect(normalize({ event: "emote", data: user })).toEqual([]);
  });
});
