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
