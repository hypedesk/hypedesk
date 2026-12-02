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

  it("ignores payloads that are not events", () => {
    expect(normalize({ id: "1", status: "ok" })).toEqual([]);
    expect(normalize(null)).toEqual([]);
  });
});
