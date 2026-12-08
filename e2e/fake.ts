// SPDX-License-Identifier: AGPL-3.0-only
// Spec-side client for the harness's fake sources (harness.ts).
import { type APIRequestContext, expect } from "@playwright/test";

// Same env vars and defaults as harness.ts.
export const CORE = `http://127.0.0.1:${process.env.E2E_CORE_PORT ?? 4850}`;
export const FAKE = `http://127.0.0.1:${process.env.E2E_FAKE_PORT ?? 4851}`;

let n = 0;
/** A per-run unique id, so specs sharing one core never see each other's messages. */
export const uid = (prefix: string) => `${prefix}-${Date.now()}-${++n}`;

/** Replays a recorded fixture through the fake source, with `data` merged into its payload. */
export async function emit(
  request: APIRequestContext,
  kind: "streamerbot" | "tikfinity",
  fixture: string,
  data: object = {},
) {
  const res = await request.post(`${FAKE}/emit/${kind}`, { data: { fixture, data } });
  expect(res.ok()).toBe(true);
  expect((await res.json()).sent).toBeGreaterThan(0);
}

/** Every request the core sent to the fake Streamer.bot. */
export async function streamerbotRequests(request: APIRequestContext) {
  // biome-ignore lint/suspicious/noExplicitAny: protocol frames are untyped JSON
  return (await (await request.get(`${FAKE}/requests`)).json()) as any[];
}

/** A Twitch chat message from the recorded fixture, with its own id, author and plain text. */
export const twitchChat = (id: string, text: string, userId = "100001") => ({
  messageId: id,
  text,
  emotes: [],
  parts: [{ type: "text", text }],
  user: { id: userId, login: `login${userId}`, name: `Name${userId}` },
});
