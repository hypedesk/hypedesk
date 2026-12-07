// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { findLeaks, scrub } from "../fixtures/scrub.ts";

const chat = {
  event: { source: "Twitch", type: "ChatMessage" },
  data: {
    user: {
      id: "987654321",
      login: "realstreamer",
      name: "RealStreamer",
      profileImageUrl: "https://cdn.example/realstreamer.png",
    },
    text: "hola realstreamerHYPE @friendo ¿todo bien?",
    emotes: [
      { id: "emotesv2_abc123", name: "realstreamerHYPE", startIndex: 5, endIndex: 20 },
      { id: "25", name: "Kappa", startIndex: 0, endIndex: 4 },
    ],
    parts: [{ type: "text", text: "Kappa hola" }],
  },
};
const other = { data: { user: { id: "55501", login: "friendo", name: "Friendo" }, text: "hi" } };

describe("scrub EventSub flat users (#206)", () => {
  it("aliases every `<prefix>_id/_login/_name` triple and leaves no original behind", () => {
    const raid = {
      data: {
        from_broadcaster_user_id: "4242",
        from_broadcaster_user_login: "raidername",
        from_broadcaster_user_name: "RaiderName",
        chatter_user_id: "777123",
        chatter_user_login: "chattername",
        chatter_user_name: "ChatterName",
        viewers: 9,
      },
    };
    const { out, secrets } = scrub([raid]);
    const json = JSON.stringify(out);
    expect(findLeaks(secrets, json)).toEqual([]);
    for (const v of ["4242", "raidername", "777123", "chattername"]) expect(json).not.toContain(v);
    expect(out[0]).toMatchObject({ data: { from_broadcaster_user_login: "user1", viewers: 9 } });
  });

  it("masks the viewer text of a redemption (user_input)", () => {
    const redemption = {
      data: { id: "r1", user_id: "4242", user_login: "redeemer", user_input: "my secret wish" },
    };
    const { out, secrets } = scrub([redemption]);
    const json = JSON.stringify(out);
    expect(json).not.toContain("secret wish");
    expect(findLeaks(secrets, json)).toEqual([]);
    expect(out[0]).toMatchObject({ data: { user_input: "xx xxxxxx xxxx" } });
  });
});

describe("scrub", () => {
  const { out, secrets } = scrub([chat, other]);
  const json = JSON.stringify(out);

  it("aliases ids, logins and names everywhere, consistently", () => {
    const [first, second] = out as (typeof chat)[];
    expect(first?.data.user).toMatchObject({ id: "100001", login: "user1", name: "User1" });
    expect(second?.data.user).toMatchObject({ id: "100002", login: "user2", name: "User2" });
    expect(first?.data.emotes[0]?.name).toBe("user1HYPE");
  });

  it("replaces avatars and channel emote ids, keeps global emotes", () => {
    const [first] = out as (typeof chat)[];
    expect(first?.data.user.profileImageUrl).toBe("https://example.invalid/avatar.png");
    expect(first?.data.emotes[0]?.id).toBe("emotesv2_000000");
    expect(first?.data.emotes[1]?.id).toBe("25");
  });

  it("masks chat text keeping length, emote names and known users", () => {
    const [first] = out as (typeof chat)[];
    expect(first?.data.text).toBe("xxxx user1HYPE @user2 ¿xxxx xxxx?");
    expect(first?.data.parts[0]?.text).toBe("Kappa xxxx");
  });

  it("leaves nothing behind", () => {
    expect(findLeaks(secrets, json)).toEqual([]);
    expect(json).not.toMatch(/realstreamer|friendo|987654321|cdn\.example|hola/i);
  });

  it("findLeaks reports surviving secrets case-insensitively", () => {
    expect(findLeaks(["RealStreamer", "ab"], "...realstreamer... ab")).toEqual(["RealStreamer"]);
  });
});
