// SPDX-License-Identifier: AGPL-3.0-only
// Twitch and Kick fixtures recorded or synthesized from Streamer.bot (docs/fixtures.md). Synthetic ones carry
// `"_synthetic": true` (all of YouTube) until a live stream records the real payload (#92).
import { fileURLToPath } from "node:url";
import { StreamEvent } from "@hypedesk/shared";
import { loadFixtures, testFixtures } from "@hypedesk/shared/testing";
import { describe, expect, it } from "vitest";
import { normalize } from "../../../src/sources/streamerbot/normalize.ts";

describe("streamerbot fixtures", () => {
  testFixtures(fileURLToPath(new URL("./fixtures", import.meta.url)), normalize);
});

// `<Name>.eventsub.json` (Twitch EventSub snake_case) and `<Name>.webhook.json` (Kick webhook shape) are
// synthetic variants of `<Name>.json`: whichever shape Streamer.bot sends, the unified event is the same (#206).
describe("streamerbot payload shapes", () => {
  const fixtures = loadFixtures(fileURLToPath(new URL("./fixtures", import.meta.url)));
  const byName = new Map(fixtures.map((f) => [f.name, f.payload]));
  // Platform user extras (color, badges, roles) only exist in the documented shape.
  const essence = (p: unknown) =>
    normalize(p).map((x) => {
      const e = x as StreamEvent;
      const who = (u: StreamEvent["user"]) =>
        u && { id: u.id, login: u.login, name: u.displayName };
      return { ...e, user: who(e.user), recipient: who(e.recipient) };
    });
  for (const { name, payload } of fixtures) {
    const doc = name.replace(/\.(eventsub|webhook)\.json$/, ".json");
    if (doc === name) continue;
    it(`${name} normalizes like ${doc}`, () => {
      expect(essence(payload)).not.toEqual([]);
      expect(essence(payload)).toEqual(essence(byName.get(doc)));
    });
  }
});

describe("normalize", () => {
  const envelope = (type: string, data: object) => ({
    timeStamp: "2026-12-01T18:30:00.000Z",
    event: { source: "Twitch", type },
    data,
  });
  const viewer = { id: "200004", login: "Viewer4", name: "Viewer4", type: "twitch", role: 1 };

  it("always names a chatter: name, else login, else id", () => {
    const chat = (user: object) =>
      (
        normalize(envelope("ChatMessage", { messageId: "m1", text: "hi", user }))[0] as never as {
          user: { displayName: unknown };
        }
      ).user.displayName;
    expect(chat({ id: "200009", login: "viewer9", role: 1 })).toBe("viewer9");
    expect(chat({ id: "200009", role: 1 })).toBe("200009");
  });

  it("drops an EventSub gifted sub (GiftSub counts it, the user is the recipient)", () => {
    const gifted = {
      user_id: "200005",
      user_login: "viewer5",
      user_name: "Viewer5",
      tier: "1000",
      is_gift: true,
    };
    expect(normalize(envelope("Sub", gifted))).toEqual([]);
    expect(normalize(envelope("Sub", { ...gifted, is_gift: false }))).toMatchObject([
      { type: "sub", amount: 1, user: { login: "viewer5" } },
    ]);
  });

  it("counts every giftee of a Kick webhook GiftSubscription, naming a single one", () => {
    const giftee = (n: number) => ({ user_id: n, username: `K${n}`, channel_slug: `k${n}` });
    const kick = (giftees: object[]) =>
      normalize({
        ...envelope("x", { gifter: giftee(1), giftees }),
        event: { source: "Kick", type: "GiftSubscription" },
      });
    expect(kick([giftee(2), giftee(3)])).toMatchObject([{ type: "giftSub", amount: 2 }]);
    expect(kick([giftee(2), giftee(3)])[0]).not.toHaveProperty("recipient");
    expect(kick([giftee(2)])).toMatchObject([{ amount: 1, recipient: { login: "k2" } }]);
  });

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

  describe("channel point redemptions (#203)", () => {
    // The real payload is EventSub snake_case (recorded in #92), not the camelCase shape in the docs.
    const redemption = (over: object = {}) =>
      envelope("RewardRedemption", {
        id: "r1",
        user_id: "200004",
        user_login: "viewer4",
        user_name: "Viewer4",
        user_input: "",
        status: "unfulfilled",
        reward: { id: "rw1", title: "Hydrate", cost: 100, prompt: "Drink water" },
        redeemed_at: "2026-12-01T18:30:01.5Z",
        ...over,
      });

    it("maps the redeemer, the cost in points and the reward", () => {
      expect(normalize(redemption())).toEqual([
        {
          id: "twitch:r1",
          platform: "twitch",
          sourceId: "twitch:streamerbot",
          type: "redemption",
          user: expect.objectContaining({ id: "200004", login: "viewer4", displayName: "Viewer4" }),
          amount: 100,
          reward: { id: "rw1", title: "Hydrate" },
          timestamp: Date.parse("2026-12-01T18:30:01.5Z"),
        },
      ]);
    });

    it("keeps the viewer's input as the message", () => {
      expect(normalize(redemption({ user_input: "play the song" }))).toMatchObject([
        { message: "play the song" },
      ]);
    });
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

  describe("youtube", () => {
    const yt = (type: string, data: object) => ({
      timeStamp: "2026-12-01T18:30:00.000Z",
      event: { source: "YouTube", type },
      data,
    });
    const yViewer = {
      id: "UC0000000000000000000009",
      login: "@YViewer9",
      name: "YViewer9",
      type: "youtube",
      isOwner: false,
      isModerator: true,
      isSponsor: true,
      isVerified: false,
    };

    it("maps chat users from YouTube's owner/moderator/sponsor flags", () => {
      const [m] = normalize(
        yt("Message", { eventId: "y1", user: yViewer, message: "hi", parts: [] }),
      );
      expect(m).toMatchObject({
        id: "youtube:y1",
        sourceId: "youtube:streamerbot",
        text: "hi",
        fragments: [{ type: "text", text: "hi" }],
        user: {
          login: "yviewer9",
          roles: { broadcaster: false, mod: true, vip: false, subscriber: true },
        },
      });
      // Streamer.bot's FirstMessage is its own per-viewer flag, not a platform first-ever flag.
      expect(m).not.toHaveProperty("isFirstMessage");
    });

    it("prices a Super Chat from microAmount when decimalAmount is missing", () => {
      const out = normalize(
        yt("SuperChat", {
          eventId: "y2",
          user: yViewer,
          microAmount: 2500000,
          currencyCode: "EUR",
        }),
      );
      expect(out).toMatchObject([{ type: "superChat", amount: 2.5, currency: "EUR" }]);
      expect(out[0]).not.toHaveProperty("message");
    });

    it("omits the amount of a Super Chat without decimalAmount or microAmount", () => {
      const out = normalize(yt("SuperChat", { eventId: "y3", user: yViewer, currencyCode: "USD" }));
      expect(out).toMatchObject([{ type: "superChat", currency: "USD" }]);
      expect(out[0]).not.toHaveProperty("amount");
      expect(StreamEvent.safeParse(out[0]).success).toBe(true);
    });

    it("drops the recipient side of a gift (MembershipGift counts it)", () => {
      expect(normalize(yt("GiftMembershipReceived", { user: yViewer, gifter: yViewer }))).toEqual(
        [],
      );
    });

    it("maps statistics to viewer stats", () => {
      expect(normalize(yt("StatisticsUpdated", { concurrentViewers: 7 }))).toEqual([
        { platform: "youtube", viewers: 7, updatedAt: Date.parse("2026-12-01T18:30:00.000Z") },
      ]);
      expect(normalize(yt("StatisticsUpdated", {}))).toEqual([]);
    });
  });

  describe("donations", () => {
    const don = (source: string, type: string, data: object) => ({
      timeStamp: "2026-12-01T18:30:00.000Z",
      event: { source, type },
      data,
    });

    it("maps a tip to a donation event naming its service", () => {
      const [e] = normalize(
        don("StreamElements", "Tip", {
          id: "t1",
          username: "Donor",
          amount: "5.50",
          currency: "EUR",
          message: "gg",
        }),
      );
      expect(e).toMatchObject({
        id: "donations:streamelements:t1",
        platform: "donations",
        sourceId: "donations:streamerbot",
        type: "donation",
        amount: 5.5,
        currency: "EUR",
        message: "gg",
        service: "streamelements",
        user: { platform: "donations", login: "donor", displayName: "Donor", badges: [] },
      });
      expect(StreamEvent.parse(e)).toHaveProperty("service", "streamelements");
    });

    it("omits a missing or unparseable amount, never NaN or 0", () => {
      for (const amount of [undefined, null, "", "abc"]) {
        const [e] = normalize(don("Kofi", "Donation", { from: "D", amount }));
        expect(e, String(amount)).not.toHaveProperty("amount");
        expect(StreamEvent.safeParse(e).success).toBe(true);
      }
    });

    it("hides the message of a private Ko-fi donation", () => {
      const [e] = normalize(
        don("Kofi", "Donation", { from: "D", amount: 3, message: "secret", isPublic: false }),
      );
      expect(e).not.toHaveProperty("message");
    });

    it("drops the donor of an anonymous donation", () => {
      const [e] = normalize(
        don("DonorDrive", "Donation", { donorName: "D", donorAmount: 5, donorIsAnonymous: true }),
      );
      expect(e).not.toHaveProperty("user");
      expect(e).toMatchObject({ amount: 5, service: "donordrive" });
    });

    it("prices a Pally.gg tip from cents when the decimal is missing", () => {
      const [e] = normalize(
        don("Pallygg", "CampaignTip", { tipId: "p1", tipGrossAmountInCents: 125 }),
      );
      expect(e).toMatchObject({ amount: 1.25 });
    });
  });

  it("ignores payloads that are not events", () => {
    expect(normalize({ id: "1", status: "ok" })).toEqual([]);
    expect(normalize(null)).toEqual([]);
  });
});

// Synthetic until a live records them (#92): field names from https://docs.streamer.bot/api/websocket/events
// (twitch/stream-update, twitch/stream-online, kick/channel-update; read 2026-12-11).
describe("stream info (#311)", () => {
  const fixtures = new Map(
    loadFixtures(fileURLToPath(new URL("./fixtures", import.meta.url))).map((f) => [
      f.name,
      f.payload,
    ]),
  );
  it.each([
    ["Twitch.StreamUpdate.json", "twitch", "Celeste", "Any% practice, then chat"],
    ["Twitch.StreamOnline.json", "twitch", "Just Chatting", "Just chatting"],
    ["Kick.ChannelUpdate.json", "kick", "Hades", "Hades runs"],
  ])("%s gives the platform's category and title", (name, platform, category, title) => {
    expect(normalize(fixtures.get(name))).toEqual([
      expect.objectContaining({ platform, category, title }),
    ]);
  });

  it("reads EventSub channel.update and drops an update without category or title", () => {
    const env = (data: object) => ({
      timeStamp: "2026-12-01T18:30:00.000Z",
      event: { source: "Twitch", type: "StreamUpdate" },
      data,
    });
    expect(normalize(env({ title: "T", category_name: "C" }))).toEqual([
      {
        platform: "twitch",
        category: "C",
        title: "T",
        updatedAt: Date.parse("2026-12-01T18:30:00.000Z"),
      },
    ]);
    expect(normalize(env({ status: "", game: null }))).toEqual([]);
  });
});

// Synthetic fixtures (Twitch.Poll*.json, Twitch.Prediction*.json), shaped like @streamerbot/client's
// twitch.types.ts (EventSub snake_case), until a live stream records them (#61).
describe("polls and predictions (#61)", () => {
  const fixtures = new Map(
    loadFixtures(fileURLToPath(new URL("./fixtures", import.meta.url))).map((f) => [
      f.name,
      f.payload,
    ]),
  );
  const one = (name: string) => normalize(fixtures.get(`Twitch.${name}.json`))[0];

  it("maps a poll's choices, votes and end", () => {
    expect(one("PollUpdated")).toEqual({
      kind: "poll",
      platform: "twitch",
      id: "poll-1",
      title: "Next game?",
      status: "active",
      choices: [
        { id: "c-1", title: "Celeste", votes: 3, points: 1 },
        { id: "c-2", title: "Hades", votes: 5, points: 0 },
      ],
      endsAt: Date.parse("2026-12-01T18:32:00Z"),
      updatedAt: Date.parse("2026-12-01T18:31:00.000Z"),
    });
  });

  it("ends, terminates and archives a poll", () => {
    expect(one("PollCompleted")).toMatchObject({ status: "ended", winnerId: "c-2" });
    expect(one("PollTerminated")).toMatchObject({ status: "ended" });
    expect(one("PollArchived")).toMatchObject({ status: "archived" });
  });

  it("maps a prediction: users as votes, Channel Points as points", () => {
    expect(one("PredictionUpdated")).toMatchObject({
      kind: "prediction",
      id: "pred-1",
      status: "active",
      choices: [
        { id: "o-1", title: "Yes", votes: 4, points: 2000 },
        { id: "o-2", title: "No", votes: 2, points: 500 },
      ],
      endsAt: Date.parse("2026-12-01T18:35:00Z"),
    });
    expect(one("PredictionLocked")).toMatchObject({ status: "locked" });
    expect(one("PredictionCompleted")).toMatchObject({ status: "ended", winnerId: "o-1" });
    expect(one("PredictionCanceled")).toMatchObject({ status: "canceled" });
    expect(one("PredictionCanceled")).not.toHaveProperty("winnerId");
  });

  it("an end without data still names its kind, for the store to close the active one", () => {
    const env = { event: { source: "Twitch", type: "PollTerminated" }, timeStamp: "x" };
    expect(normalize(env)).toMatchObject([{ kind: "poll", id: "", status: "ended", choices: [] }]);
  });
});

describe("unexpected shapes (#512)", () => {
  const envelope = (type: string, data: object) => ({
    timeStamp: "2026-12-01T18:30:00.000Z",
    event: { source: "Twitch", type },
    data,
  });
  const viewer = { id: "200004", login: "Viewer4", name: "Viewer4", type: "twitch", role: 1 };

  it("reads deletion targets in snake_case and drops a deletion that names none (#512)", () => {
    const del = (type: string, data: object) => normalize(envelope(type, data));
    expect(del("ChatMessageDeleted", { message_id: "m9" })).toMatchObject([
      { scope: "message", messageId: "twitch:m9" },
    ]);
    expect(del("UserBanned", { target_user_id: 77 })).toMatchObject([
      { scope: "user", userId: "77" },
    ]);
    expect(del("UserTimedOut", { user_id: "78" })).toMatchObject([{ scope: "user", userId: "78" }]);
    expect(del("UserBanned", {})).toEqual([]);
  });

  it("a chat message with null parts is empty, not a crash (#512)", () => {
    expect(
      normalize(
        envelope("ChatMessage", { messageId: "m1", text: "hi", user: viewer, parts: null }),
      ),
    ).toMatchObject([{ fragments: [] }]);
  });
});
