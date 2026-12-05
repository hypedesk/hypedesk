// SPDX-License-Identifier: AGPL-3.0-only
// Starts the core with fictional sample chat and events, for README screenshots (#20) and UI demos.
// No real people: every name and message below is made up. Uses a throwaway database.
// Usage: bun run --filter @hypedesk/dashboard build && bun scripts/demo.ts
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  ChatMessage,
  ConnectionStatus,
  DataSource,
  Platform,
  StreamEvent,
  UnifiedUser,
  ViewerStats,
} from "../packages/shared/src/index.ts";

process.env.HYPEDESK_DB = join(mkdtempSync(join(tmpdir(), "hypedesk-demo-")), "demo.db");
const { main } = await import("../apps/core/src/index.ts");
const { bus, api, stop } = await main();

const caps = {
  readChat: true,
  readEvents: true,
  viewerCount: true,
  sendMessage: true,
  replyMessage: true,
  deleteMessage: true,
  timeout: true,
  ban: true,
  updateStreamInfo: false,
  polls: false,
};
const t0 = Date.now() - 20 * 60_000; // stream "started" 20 minutes ago
let seq = 0;

function demoSource(platform: Platform, kind: "streamerbot" | "tikfinity") {
  const id = `${platform}:${kind}`;
  const subs = { m: new Set<(m: ChatMessage) => void>(), e: new Set<(e: StreamEvent) => void>() };
  const stats = new Set<(s: ViewerStats) => void>();
  const status = new Set<(s: ConnectionStatus) => void>();
  const on =
    <T>(set: Set<T>) =>
    (cb: T) => {
      set.add(cb);
      return () => void set.delete(cb);
    };
  const source = {
    id,
    platform,
    kind,
    capabilities: caps,
    connect: async () => {},
    disconnect: async () => {},
    onStatus: on(status),
    onMessage: on(subs.m),
    onEvent: on(subs.e),
    onStats: on(stats),
    sendMessage: async () => {},
    deleteMessage: async () => {},
    timeout: async () => {},
    ban: async () => {},
  } as unknown as DataSource;
  bus.addSource(source);
  api.addSource(source);
  for (const cb of status) cb("connected");

  const user = (login: string, extra: Partial<UnifiedUser["roles"]> = {}, color?: string) => ({
    platform,
    id: `demo-${login}`,
    login: login.toLowerCase(),
    displayName: login,
    ...(color ? { color } : {}),
    badges: [],
    roles: { broadcaster: false, mod: false, vip: false, subscriber: false, ...extra },
  });
  return {
    say(login: string, text: string, roles?: Partial<UnifiedUser["roles"]>, color?: string) {
      const m: ChatMessage = {
        id: `${platform}:demo${++seq}`,
        platform,
        sourceId: id,
        user: user(login, roles, color),
        text,
        fragments: [{ type: "text", text }],
        timestamp: Date.now(),
      };
      for (const cb of subs.m) cb(m);
    },
    event(type: StreamEvent["type"], login: string, more: Partial<StreamEvent> = {}) {
      const e = {
        id: `${platform}:demoev${++seq}`,
        platform,
        sourceId: id,
        type,
        user: user(login),
        timestamp: Date.now(),
        ...more,
      } as StreamEvent;
      for (const cb of subs.e) cb(e);
    },
    viewers(viewers: number) {
      for (const cb of stats) cb({ platform, viewers, updatedAt: Date.now(), startedAt: t0 });
    },
  };
}

const twitch = demoSource("twitch", "streamerbot");
const kick = demoSource("kick", "streamerbot");
const youtube = demoSource("youtube", "streamerbot");
const tiktok = demoSource("tiktok", "tikfinity");

twitch.viewers(184);
kick.viewers(62);
youtube.viewers(41);
tiktok.viewers(327);

const script: (() => void)[] = [
  () =>
    twitch.say(
      "PixelPanda",
      "good evening chat! ready for the boss fight?",
      { subscriber: true },
      "#9146ff",
    ),
  () => tiktok.say("lunar_moth", "first time here, this game looks amazing"),
  () => kick.say("RetroRaccoon", "let's goooo"),
  () => twitch.event("follow", "QuietComet"),
  () => youtube.say("Maple Byte", "greetings from the YouTube side 👋"),
  () => twitch.say("NightOwlMod", "reminder: be nice in chat 💜", { mod: true }, "#00b5ad"),
  () => tiktok.event("tiktokGift", "sunny_kettle", { amount: 5, giftName: "Rose" }),
  () => twitch.event("sub", "CopperFox", { amount: 1 }),
  () => kick.say("GlitchGoose", "that jump was clean"),
  () =>
    youtube.event("superChat", "Maple Byte", {
      amount: 5,
      currency: "USD",
      message: "for snacks!",
    }),
  () => tiktok.say("sunny_kettle", "can you try the hard mode next?"),
  () => twitch.event("cheer", "PixelPanda", { amount: 500, message: "boss down soon" }),
  () => twitch.say("CopperFox", "thanks for the stream, the music is great", { subscriber: true }),
  () => kick.event("follow", "TinyTurtle"),
  () => tiktok.say("lunar_moth", "followed!"),
  () => twitch.event("raid", "StarlightStudio", { amount: 23 }),
  () => youtube.say("Maple Byte", "the overlay looks so clean"),
  () => twitch.say("QuietComet", "hello from the raid!", {}, "#ff7f50"),
];

// Live, not only replayed: one item every 400 ms, looping, so any page opened later fills up too.
let step = 0;
setInterval(() => script[step++ % script.length]?.(), 400);

console.log(`Demo running. Dashboard: http://${api.address}:${api.port}/`);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => void stop().finally(() => process.exit(0)));
