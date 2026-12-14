// SPDX-License-Identifier: AGPL-3.0-only
// Synthetic chat messages: seven users cycling, one per second.
import type { ChatMessage } from "@hypedesk/widget-sdk";

export const message = (n: number, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `twitch:m${n}`,
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  user: {
    platform: "twitch",
    id: `u${n % 7}`,
    login: `user${n % 7}`,
    displayName: `User${n % 7}`,
    badges: [],
    roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
  },
  text: `hello ${n}`,
  fragments: [{ type: "text", text: `hello ${n}` }],
  timestamp: 1_700_000_000_000 + n * 1000,
  ...over,
});
