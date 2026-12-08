// SPDX-License-Identifier: AGPL-3.0-only
// TikFinity fixtures recorded in a real TikTok LIVE (#94, spikes/tikfinity). Gifts were not recorded yet: the
// `gift*.json` fixtures are `"_synthetic": true`, TikFinity's flat format plus tiktok-live-connector v1 gift fields.
// Stickers and chat emotes were not recorded either (#263): `emote.json` and `chat.emotes.json` are synthetic, built
// from tiktok-live-connector v1 (main, src/lib/webcastDataConverter.js: emote → flat emoteId/emoteImageUrl; chat
// emotes → { emoteId, emoteImageUrl, placeInComment }, placeInComment being the 0-based index in `comment` where the
// emote goes, per src/proto/tiktokSchema.proto). The v2 shapes (ts-rewrite branch, tiktok-live-proto v3:
// emoteList[].image.urlList, emotes[].{ index, emote }) are covered inline below.
// Exception to AGENTS.md workflow rule 3 (fixtures are recorded): no live payload exists yet, so these synthetic
// fixtures ship with the mapper and the source always captures the first real frame of each (#263). A follow-up
// issue replaces them with a recording.
import { fileURLToPath } from "node:url";
import { testFixtures } from "@hypedesk/shared/testing";
import { describe, expect, it } from "vitest";
import { normalize, unverified } from "../../../src/sources/tikfinity/normalize.ts";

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
    expect(normalize({ event: "mystery", data: user })).toEqual([]);
  });

  const emote = (name: string, url = name) => ({
    type: "emote",
    name,
    imageUrl: `https://x/${url}`,
    provider: "native",
  });

  it("maps a sticker to an emote-only message, v1 flat and v2 emoteList", () => {
    const v1 = normalize({
      event: "emote",
      data: { ...user, emoteId: "e1", emoteImageUrl: "https://x/e1" },
    });
    expect(v1).toMatchObject([{ id: "tiktok:9", text: "e1", fragments: [emote("e1")] }]);
    const list = [{ emoteId: "e2", image: { urlList: ["https://x/e2"] } }];
    const [v2] = normalize({ event: "emote", data: { ...user, emoteList: list } });
    expect(v2).toMatchObject({ fragments: [emote("e2")] });
  });

  it("never names an emote after its numeric id; reads id and emote.emoteId too", () => {
    const [s] = normalize({
      event: "emote",
      data: { ...user, emoteId: "123", emoteImageUrl: "https://x/s" },
    });
    expect(s).toMatchObject({ text: ":sticker:", fragments: [emote(":sticker:", "s")] });
    const list = [
      { emote: { emoteId: "wave", image: { url: "https://x/w" } } },
      { id: "hi", image: { urlList: ["https://x/h"] } },
    ];
    const [l] = normalize({ event: "emote", data: { ...user, emoteList: list } });
    expect(l).toMatchObject({ text: "wave hi", fragments: [emote("wave", "w"), emote("hi", "h")] });
    const emotes = [{ emoteId: "7", emoteImageUrl: "https://x/7", placeInComment: 0 }];
    const [c] = normalize({ event: "chat", data: { ...user, comment: "yo", emotes } });
    expect(c).toMatchObject({ fragments: [emote(":emote:", "7"), { type: "text", text: "yo" }] });
  });

  it("counts emote positions in code points, never splitting a surrogate pair", () => {
    const emotes = [{ emoteId: "a", emoteImageUrl: "https://x/a", placeInComment: 1 }];
    const [m] = normalize({ event: "chat", data: { ...user, comment: "😀b", emotes } });
    expect(m).toMatchObject({
      fragments: [{ type: "text", text: "😀" }, emote("a"), { type: "text", text: "b" }],
    });
  });

  it("drops a sticker without an image instead of showing an empty message", () => {
    expect(normalize({ event: "emote", data: { ...user, emoteId: "e1" } })).toEqual([]);
  });

  it("places chat emotes at their index in the comment, v1 and v2", () => {
    const emotes = [
      { emoteId: "b", emoteImageUrl: "https://x/b", placeInComment: 9 },
      { index: 2, emote: { emoteId: "a", image: { urlList: ["https://x/a"] } } },
    ];
    const [m] = normalize({ event: "chat", data: { ...user, comment: "hi there", emotes } });
    expect(m).toMatchObject({
      text: "hi there",
      fragments: [
        { type: "text", text: "hi" },
        emote("a"),
        { type: "text", text: " there" },
        emote("b"),
      ],
    });
  });

  it("keeps the text when an emote shape is unknown", () => {
    const [m] = normalize({
      event: "chat",
      data: { ...user, comment: "hey", emotes: [{ weird: 1 }, null] },
    });
    expect(m).toMatchObject({ text: "hey", fragments: [{ type: "text", text: "hey" }] });
  });

  it("marks emote frames and chats with emotes as unverified, for capture", () => {
    expect(unverified({ event: "emote", data: user })).toBe("emote");
    expect(unverified({ event: "chat", data: { emotes: [{}] } })).toBe("chat.emotes");
    expect(unverified({ event: "chat", data: { emotes: [] } })).toBeUndefined();
    expect(unverified({ event: "gift", data: user })).toBeUndefined();
  });
});
