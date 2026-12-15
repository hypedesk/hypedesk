// SPDX-License-Identifier: AGPL-3.0-only
// Shared fake Streamer.bot WebSocket server speaking the documented protocol
// (https://docs.streamer.bot/api/websocket/guide/authentication, .../api/websocket/requests).
import { BRIDGE_ACTION, BRIDGE_VERSION } from "../../../src/sources/streamerbot/index.ts";

export const PASSWORD = "hunter2-test";
export const SALT = "c2FsdA==";
export const CHALLENGE = "Y2hhbGxlbmdl";
// challengeResponse(PASSWORD, SALT, CHALLENGE), computed with OpenSSL (see protocol-auth.test.ts).
export const EXPECTED_AUTH = "5zDzEe0ctpD/rjJko1vDVFjXK+VoeBe2v+C4+FzXDvs=";

export interface Server {
  auth: boolean;
  bridge: boolean;
  /** Result the bridge broadcasts for each DoAction. */
  bridgeResult: { ok: boolean; error?: string } | null;
  /** Version the imported pack reports to the `version` op; 1 = a pack from before #60, which has no such op. */
  bridgeVersion?: number;
  /** GetBroadcaster reply; null answers with an error. */
  broadcaster?: Frame | null;
  /** Subscribe fails when it names this event, like an older Streamer.bot would. */
  unknownEvent?: string;
}

// Synthetic, shaped like the GetBroadcaster example in https://docs.streamer.bot/api/websocket/requests
// (Twitch `broadcastUser` is the login: spikes/streamerbot-actions times it out by it).
export const BROADCASTER = {
  platforms: {
    twitch: {
      broadcastUser: "streamer_tw",
      broadcastUserName: "Streamer_TW",
      broadcastUserId: 100001,
    },
    kick: {
      broadcasterLogin: "streamer_kk",
      broadcasterUserName: "Streamer_KK",
      broadcasterUserId: "300001",
    },
    youtube: { broadcastUserName: "Streamer YT", broadcastUserId: "UC0000" },
  },
  connected: ["twitch", "kick", "youtube"],
  disconnected: [],
};

// biome-ignore lint/suspicious/noExplicitAny: protocol frames are untyped JSON
export type Frame = any;

export class FakeWS {
  static sockets: FakeWS[] = [];
  static server: Server;
  sent: Frame[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number; reason: string }) => void;
  onerror?: (e: unknown) => void;
  closed = false;

  // Frames arrive as microtasks, not timers: a whole handshake finishes before any real timer
  // (the source's 50 ms request timeouts) can fire, however slow the runner (#27).
  constructor(readonly url: string) {
    FakeWS.sockets.push(this);
    queueMicrotask(() => {
      this.onopen?.();
      this.recv({
        request: "Hello",
        info: { version: "1.0.7" },
        ...(FakeWS.server.auth ? { authentication: { salt: SALT, challenge: CHALLENGE } } : {}),
      });
    });
  }

  recv(m: Frame) {
    queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(m) }));
  }

  send(raw: string) {
    const m = JSON.parse(raw);
    this.sent.push(m);
    const s = FakeWS.server;
    const reply = (extra: object = {}) => this.recv({ id: m.id, status: "ok", ...extra });
    switch (m.request) {
      case "Authenticate":
        if (m.authentication === EXPECTED_AUTH) reply();
        else this.recv({ id: m.id, status: "error", error: "Authentication failed" });
        break;
      case "GetActions":
        reply({
          actions: s.bridge ? [{ id: "a1", name: BRIDGE_ACTION, enabled: true }] : [],
        });
        break;
      case "GetBroadcaster":
        if (s.broadcaster === null) this.recv({ id: m.id, status: "error", error: "nope" });
        else reply(s.broadcaster ?? BROADCASTER);
        break;
      case "SendMessage":
        if (s.auth) reply();
        else this.recv({ id: m.id, status: "error", error: "Authentication required" });
        break;
      case "DoAction":
        reply();
        if (m.args.hd_op === "version" && s.bridgeResult) {
          const v = s.bridgeVersion ?? BRIDGE_VERSION;
          this.recv({
            event: { source: "General", type: "Custom" },
            data: {
              hypedesk: "result",
              id: m.args.hd_id,
              ...(v < 2
                ? { ok: false, error: `unsupported ${m.args.hd_platform}:version` }
                : { ok: true, version: v }),
            },
          });
        } else if (s.bridgeResult)
          this.recv({
            event: { source: "General", type: "Custom" },
            data: { hypedesk: "result", id: m.args.hd_id, ...s.bridgeResult },
          });
        break;
      case "Subscribe":
        if (s.unknownEvent && JSON.stringify(m.events).includes(`"${s.unknownEvent}"`))
          this.recv({ id: m.id, status: "error", error: "Unknown event" });
        else reply();
        break;
      default:
        reply();
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    queueMicrotask(() => this.onclose?.({ code: 1000, reason: "" }));
  }

  /** Server-side drop. */
  drop() {
    this.closed = true;
    this.onclose?.({ code: 1006, reason: "gone" });
  }
}
