// SPDX-License-Identifier: AGPL-3.0-only
// Twitch fixtures recorded or synthesized from Streamer.bot (docs/fixtures.md). Synthetic ones carry
// `"_synthetic": true` until a live stream records the real payload (#92).
import { fileURLToPath } from "node:url";
import { testFixtures } from "@hypedesk/shared/testing";
import { describe, expect, it } from "vitest";
import { normalize } from "../../../src/sources/streamerbot/normalize.ts";

describe("streamerbot fixtures", () => {
  testFixtures(fileURLToPath(new URL("./fixtures", import.meta.url)), normalize);
});

describe("normalize", () => {
  const envelope = (type: string, data: object) => ({
    timeStamp: "2026-12-01T18:30:00.000Z",
    event: { source: "Twitch", type },
    data,
  });
  const viewer = { id: "200004", login: "Viewer4", name: "Viewer4", type: "twitch", role: 1 };

  it("drops the per-recipient GiftSub of a gift bomb (the GiftBomb counts them)", () => {
    const gift = {
      user: viewer,
      recipient: viewer,
      fromCommunitySubGift: true,
      communityGiftId: "c1",
    };
    expect(normalize(envelope("GiftSub", gift))).toEqual([]);
  });

  it("splits @mentions out of text parts", () => {
    const out = normalize(
      envelope("ChatMessage", {
        messageId: "m1",
        user: viewer,
        text: "hi @Bob!",
        parts: [{ type: "text", text: "hi @Bob!" }],
        createdAt: "2026-12-01T18:30:00.000Z",
      }),
    );
    expect(out).toMatchObject([
      {
        fragments: [
          { type: "text", text: "hi " },
          { type: "mention", login: "bob" },
          { type: "text", text: "!" },
        ],
      },
    ]);
  });

  it("maps a Twitch reply", () => {
    const out = normalize(
      envelope("ChatMessage", {
        messageId: "m2",
        user: viewer,
        text: "yes",
        parts: [{ type: "text", text: "yes" }],
        isReply: true,
        reply: { msgId: "m1", userLogin: "bob", msgBody: "hi" },
      }),
    );
    expect(out).toMatchObject([{ replyTo: { id: "twitch:m1", login: "bob", text: "hi" } }]);
  });

  describe("kick", () => {
    const kick = (type: string, data: object) => ({
      timeStamp: "2026-12-01T18:30:00.000Z",
      event: { source: "Kick", type },
      data,
    });
    const kViewer = { id: "300011", login: "KViewer11", name: "KViewer11", type: "kick", role: 1 };

    it("maps chat with emotes and mentions, timed at reception, without a first-ever flag", () => {
      const out = normalize(
        kick("ChatMessage", {
          messageId: "k1",
          user: { ...kViewer, color: "#53FC18", isSubscribed: true },
          text: "hi @Bob [emote:37226:KEKW]",
          parts: [
            { type: "text", text: "hi @Bob " },
            {
              type: "emote",
              text: "KEKW",
              imageUrl: "https://files.kick.com/emotes/37226/fullsize",
            },
          ],
        }),
      );
      expect(out).toEqual([
        expect.objectContaining({
          id: "kick:k1",
          platform: "kick",
          sourceId: "kick:streamerbot",
          timestamp: Date.parse("2026-12-01T18:30:00.000Z"),
          fragments: [
            { type: "text", text: "hi " },
            { type: "mention", login: "bob" },
            { type: "text", text: " " },
            {
              type: "emote",
              name: "KEKW",
              imageUrl: "https://files.kick.com/emotes/37226/fullsize",
              provider: "native",
            },
          ],
        }),
      ]);
      expect(out[0]).not.toHaveProperty("isFirstMessage");
      expect(out[0]).toMatchObject({ user: { color: "#53FC18", roles: { subscriber: true } } });
    });

    it("gives events without a native id a synthetic one from type, user and time", () => {
      const out = normalize(
        kick("Follow", { user: kViewer, timestamp: "2026-12-01T18:31:00.000Z" }),
      );
      expect(out).toMatchObject([
        { id: `kick:follow-300011-${Date.parse("2026-12-01T18:31:00.000Z")}`, type: "follow" },
      ]);
    });

    it("drops the gifter of an anonymous gift", () => {
      const out = normalize(
        kick("GiftSubscription", { isAnonymous: true, user: kViewer, recipient: kViewer }),
      );
      expect(out[0]).not.toHaveProperty("user");
      expect(out).toMatchObject([{ type: "giftSub", amount: 1, recipient: { id: "300011" } }]);
    });

    it("maps a flat KicksGifted payload too (schema unconfirmed until #92)", () => {
      const out = normalize(kick("KicksGifted", { user: kViewer, amount: 50, message: "gg" }));
      expect(out).toMatchObject([{ type: "kicksGift", amount: 50, message: "gg" }]);
      expect(normalize(kick("KicksGifted", { user: kViewer }))[0]).not.toHaveProperty("amount");
    });
  });

  it("ignores payloads that are not events", () => {
    expect(normalize({ id: "1", status: "ok" })).toEqual([]);
    expect(normalize(null)).toEqual([]);
  });
});
