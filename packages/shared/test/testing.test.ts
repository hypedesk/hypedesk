// SPDX-License-Identifier: AGPL-3.0-only
// Proves the fixture harness on real Streamer.bot recordings (migrated from spikes/streamerbot).
// The normalizer here is a minimal stand-in: the real one comes with the Streamer.bot source (#27).
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ChatMessage, Platform, UnifiedUser } from "../src/index.ts";
import { withRaw } from "../src/index.ts";
import { testFixtures } from "../src/testing/index.ts";

// biome-ignore lint/suspicious/noExplicitAny: upstream payloads are untyped by nature
type Any = any;

const user = (platform: Platform, u: Any): UnifiedUser => ({
  platform,
  id: String(u.id),
  login: String(u.login).toLowerCase(),
  displayName: u.name,
  avatarUrl: u.profilePicture,
  color: u.color,
  badges: (u.badges ?? []).map((b: Any) => ({
    id: b.id ?? `${b.name}/${b.version}`,
    imageUrl: b.imageUrl,
    label: b.name,
  })),
  roles: {
    broadcaster: u.role === 4,
    mod: u.role >= 3,
    vip: u.role === 2,
    subscriber: !!(u.subscribed ?? u.isSubscribed),
  },
});

function normalize(msg: Any): ChatMessage | undefined {
  const platform = String(msg.event.source).toLowerCase() as Platform;
  if (msg.event.type !== "ChatMessage") return undefined; // FirstWord(s) duplicate the chat message
  const d = msg.data;
  return {
    id: `${platform}:${d.messageId}`,
    platform,
    sourceId: `${platform}:streamerbot`,
    user: user(platform, d.user),
    text: d.text,
    fragments: d.parts.map((p: Any) =>
      p.type === "emote"
        ? { type: "emote", name: p.text, imageUrl: p.imageUrl, provider: "native" }
        : { type: "text", text: p.text },
    ),
    timestamp: Date.parse(d.meta?.createdAt ?? msg.timeStamp),
  };
}

describe("streamerbot fixtures", () => {
  testFixtures(fileURLToPath(new URL("./fixtures/streamerbot", import.meta.url)), normalize);
});

describe("withRaw", () => {
  it("attaches the raw payload only in debug mode", () => {
    expect(withRaw(false, { a: 1 }, { x: 2 })).toEqual({ a: 1 });
    expect(withRaw(true, { a: 1 }, { x: 2 })).toEqual({ a: 1, raw: { x: 2 } });
  });
});
