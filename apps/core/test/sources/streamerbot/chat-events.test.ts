// SPDX-License-Identifier: AGPL-3.0-only
// The chat events snapshot in @hypedesk/shared (test-only export, used by the dashboard chat
// widget tests) is these recorded Streamer.bot payloads as the normalizer turns them into
// events. It fails when they drift. Regenerate it with:
//   bunx vitest run -u apps/core/test/sources/streamerbot/chat-events.test.ts
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test } from "vitest";
import { normalize } from "../../../src/sources/streamerbot/normalize.ts";

const SNAPSHOT = createRequire(import.meta.url).resolve(
  "@hypedesk/shared/fixtures/chat-events.json",
);

const event = (name: string, data: Record<string, unknown> = {}) => {
  const p = JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), "utf8"));
  return normalize({ ...p, data: { ...p.data, ...data } })[0];
};

test("the shared chat events snapshot is what the normalizer makes of the recordings", async () => {
  const events = {
    "Twitch.RewardRedemption": event("Twitch.RewardRedemption"),
    "Twitch.RewardRedemption.withInput": event("Twitch.RewardRedemption", {
      id: "r2",
      user_input: "read this please",
    }),
    "Twitch.Sub": event("Twitch.Sub"),
    "Twitch.Follow": event("Twitch.Follow"),
    "Twitch.ReSub": event("Twitch.ReSub"),
    "Kick.Resubscription": event("Kick.Resubscription"),
  };
  await expect(`${JSON.stringify(events, null, 2)}\n`).toMatchFileSnapshot(SNAPSHOT);
});
