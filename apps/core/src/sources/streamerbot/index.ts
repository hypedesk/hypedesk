// SPDX-License-Identifier: AGPL-3.0-only
// Streamer.bot WebSocket source (#27). One connection per platform: subscriptions are per connection,
// so Kick (#28, `kick:streamerbot`), YouTube (#29, `youtube:streamerbot`) and donations (#30, `donations:streamerbot`)
// are another `createStreamerbotSource({ platform })`.
// Protocol (read 2026-12-02): https://docs.streamer.bot/api/websocket/guide/authentication
// and https://docs.streamer.bot/api/websocket/requests. Plain WebSocket, no client library: the
// protocol is a handful of JSON frames, and @streamerbot/client resolves connect() before auth (spike #3).
import {
  type Capabilities,
  type ChatMessage,
  type ConnectionStatus,
  type DataSource,
  type Message,
  type MessageCode,
  type MessageDeletion,
  type Poll,
  type PollAction,
  type SourceAccount,
  type StreamEvent,
  type StreamInfoUpdate,
  type Unsubscribe,
  type ViewerStats,
  withRaw,
} from "@hypedesk/shared";
import { MessageError } from "../../messages.ts";
import type { SecretStore } from "../../secrets/index.ts";
import type { Capture } from "../capture.ts";
import { challengeResponse } from "../protocol-auth.ts";
import { createReconnector, FatalConnectionError, type Timers } from "../reconnect.ts";
import {
  EVENTS,
  mapped,
  type Normalized,
  normalize,
  type StreamerbotPlatform,
  YOUTUBE_ALL,
} from "./normalize.ts";

/** Name of the imported action pack that replies and moderates (spike #3, spikes/streamerbot-actions). */
export const BRIDGE_ACTION = "HypeDesk Bridge";
/** The pack's `version` op (#60). Bump with HypeDeskBridge.cs, so an older import asks for a re-import. */
export const BRIDGE_VERSION = 3;

type Socket = Pick<WebSocket, "send" | "close"> & {
  onopen: ((e: never) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number; reason: string }) => void) | null;
  onerror: ((e: never) => void) | null;
};

export interface StreamerbotOptions {
  platform?: StreamerbotPlatform;
  url?: string;
  secrets: Pick<SecretStore, "get">;
  /** Attach upstream payloads to emitted items (docs/fixtures.md). */
  debug?: boolean;
  /** Keeps unmapped or incomplete event payloads for new fixtures (#206). */
  capture?: Capture;
  WebSocket?: new (url: string) => Socket;
  timers?: Timers;
  /** Minimum gap between chat sends (BRIEF §10). Streamer.bot doesn't throttle them (spike #3). */
  sendIntervalMs?: number;
  /** How long to wait for a request reply or the bridge's result broadcast. */
  actionTimeoutMs?: number;
}

type Action = keyof Capabilities;

// biome-ignore lint/suspicious/noExplicitAny: protocol frames are untyped JSON
type Frame = any;

const listeners = <T extends unknown[]>() => {
  const set = new Set<(...a: T) => void>();
  return {
    emit: (...a: T) => {
      for (const cb of set) cb(...a);
    },
    on: (cb: (...a: T) => void): Unsubscribe => {
      set.add(cb);
      return () => set.delete(cb);
    },
  };
};

const SERVICE = { service: "Streamer.bot" };
const NOT_CONNECTED: Message = { code: "source.notConnected", params: SERVICE };
const NO_AUTH: Message = { code: "streamerbot.noAuth" };
const NO_BRIDGE: Message = { code: "streamerbot.noBridge", params: { action: BRIDGE_ACTION } };
const BRIDGE_OUTDATED: Message = {
  code: "streamerbot.bridgeOutdated",
  params: { action: BRIDGE_ACTION },
};
const NOT_YET: Message = { code: "source.notYet", params: SERVICE };
// spikes/streamerbot-actions: YouTube CPH calls were left out untested (spike #3).
const NO_YT_BRIDGE: Message = {
  code: "streamerbot.noYoutubeBridge",
  params: { action: BRIDGE_ACTION },
};
const DONATIONS_ONLY: Message = { code: "streamerbot.donationsOnly" };
const TWITCH_ONLY: Message = { code: "polls.twitchOnly" };

/**
 * The connected account from a GetBroadcaster reply (https://docs.streamer.bot/api/websocket/requests).
 * Twitch `broadcastUser` is the login (spikes/streamerbot-actions times out by it). YouTube has a
 * channel name but no login, and donations no account: both are left out.
 */
function accountOf(platform: StreamerbotPlatform, reply: Frame): SourceAccount | undefined {
  const p = reply?.platforms?.[platform];
  const [login, displayName] =
    platform === "twitch"
      ? [p?.broadcastUser, p?.broadcastUserName]
      : platform === "kick"
        ? [p?.broadcasterLogin, p?.broadcasterUserName]
        : [];
  if (typeof login !== "string" || !login) return undefined;
  return typeof displayName === "string" && displayName ? { login, displayName } : { login };
}

export function createStreamerbotSource(opts: StreamerbotOptions): DataSource {
  const platform = opts.platform ?? "twitch";
  const url = opts.url ?? "ws://127.0.0.1:8080/";
  const WS = opts.WebSocket ?? (globalThis.WebSocket as unknown as new (url: string) => Socket);
  const timers = opts.timers ?? {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  };
  const sendIntervalMs = opts.sendIntervalMs ?? 1500;
  const actionTimeoutMs = opts.actionTimeoutMs ?? 8000;
  const debug = opts.debug ?? false;

  const out = {
    message: listeners<[ChatMessage]>(),
    event: listeners<[StreamEvent]>(),
    stats: listeners<[ViewerStats]>(),
    del: listeners<[MessageDeletion]>(),
    info: listeners<[StreamInfoUpdate]>(),
    poll: listeners<[Poll]>(),
  };

  // Per-connection state.
  let ws: Socket | undefined;
  let authed = false;
  let bridge = false;
  /** Whether the imported pack is BRIDGE_VERSION or newer (a pack before #60 has no `version` op). */
  let bridgeCurrent = false;
  let account: SourceAccount | undefined;
  let seq = 0;
  // Per socket: a late close of an old socket must not abort the new one's requests (#512).
  const pendings = new WeakMap<Socket, Map<string, (frame: Frame) => void>>();
  const pendingOf = (sock: Socket) => {
    const m = pendings.get(sock) ?? new Map<string, (frame: Frame) => void>();
    pendings.set(sock, m);
    return m;
  };
  // ponytail: grows with unique users per session; the bridge moderates by login, the API by user id.
  const logins = new Map<string, string>();
  let nextSendAt = 0;
  /** Whether the last viewer count was above zero (only YouTube reports one). */
  let counting = false;
  /** A source that is down reports no viewers instead of its last count (#512). */
  const offline = () => {
    if (!counting) return;
    counting = false;
    out.stats.emit({ platform, viewers: 0, updatedAt: Date.now() });
  };

  const wait = <T>(register: (done: (v: T) => void) => () => void, ms: number, why: () => Error) =>
    new Promise<T>((resolve, reject) => {
      const unregister = register((v) => {
        timers.clearTimeout(timer);
        unregister();
        resolve(v);
      });
      const timer = timers.setTimeout(() => {
        unregister();
        reject(why());
      }, ms);
    });

  /** Sends a request on `sock` and resolves with its reply frame. */
  const request = (sock: Socket, req: Frame): Promise<Frame> => {
    const id = `hd-${++seq}`;
    const pending = pendingOf(sock);
    const reply = wait<Frame>(
      (done) => {
        pending.set(id, done);
        return () => pending.delete(id);
      },
      actionTimeoutMs,
      () => new MessageError("streamerbot.noAnswer", { request: String(req.request) }),
    );
    sock.send(JSON.stringify({ ...req, id }));
    return reply;
  };

  const ok = async (sock: Socket, req: Frame) => {
    const r = await request(sock, req);
    if (r.closed) throw new MessageError("source.connectionClosed", SERVICE);
    if (r.status !== "ok")
      throw new MessageError("streamerbot.refused", {
        request: String(req.request),
        error: String(r.error ?? r.status),
      });
    return r;
  };

  const emit = (item: Normalized, payload: unknown) => {
    for (const u of "user" in item ? [item.user, (item as StreamEvent).recipient] : [])
      if (u) logins.set(u.id, u.login);
    const x = withRaw(debug, item, payload);
    if ("viewers" in x) {
      counting = x.viewers > 0;
      out.stats.emit(x);
    } else if ("scope" in x) out.del.emit(x);
    else if ("fragments" in x) out.message.emit(x);
    else if ("type" in x) out.event.emit(x);
    else if ("kind" in x) out.poll.emit(x);
    else out.info.emit(x);
  };

  const onFrame = (sock: Socket, raw: unknown) => {
    const pending = pendingOf(sock);
    let frame: Frame;
    try {
      frame = JSON.parse(String(raw));
    } catch {
      return;
    }
    // Before any filtering (#264). Received frames never hold the password: only its hash is sent.
    opts.capture?.record?.(`${platform}:streamerbot`, frame);
    if (frame?.id !== undefined && pending.has(frame.id)) return pending.get(frame.id)?.(frame);
    if (frame?.event?.source === "General" && frame.data?.hypedesk === "result") {
      const key = `bridge:${frame.data.id}`;
      if (pending.has(key)) pending.get(key)?.(frame.data);
      return;
    }
    let items: Normalized[];
    try {
      items = normalize(frame);
    } catch (err) {
      // The payload holds personal data: name only the source and the error. Not rethrown: the
      // packaged app exits on an uncaught exception, which would end the stream (#512).
      console.warn(`Streamer.bot (${platform}) sent a frame it could not read: ${err}`);
      if (typeof frame?.event?.source === "string" && frame.event.source !== "General")
        opts.capture?.(
          `${platform}:streamerbot`,
          `${frame.event.source}.${frame.event.type}`,
          frame,
          undefined,
        );
      return;
    }
    // General.Custom is other actions' traffic, not an event we subscribed to.
    if (typeof frame?.event?.source === "string" && frame.event.source !== "General")
      opts.capture?.(
        `${platform}:streamerbot`,
        `${frame.event.source}.${frame.event.type}`,
        frame,
        mapped(frame) ? items : undefined,
      );
    for (const item of items) emit(item, frame);
  };

  /** Whether the bridge action is imported and enabled (GetActions). */
  async function readBridge(sock: Socket) {
    const { actions = [] } = await ok(sock, { request: "GetActions" });
    bridge = actions.some((a: Frame) => a.name === BRIDGE_ACTION && a.enabled !== false);
    // ponytail: a pack that never answers (e.g. it fails to compile) delays the connection by
    // actionTimeoutMs once; it then counts as outdated, so a re-import is offered.
    bridgeCurrent =
      bridge &&
      (platform === "twitch" || platform === "kick") &&
      (await doBridge(sock, "version", {}).then(
        (r) => r.ok === true && Number(r.version) >= BRIDGE_VERSION,
        () => false,
      ));
  }

  async function open(onClose: (reason?: string) => void) {
    const sock = new WS(url);
    let hello: (f: Frame) => void = () => {};
    let fail: (e: Error) => void = () => {};
    const opened = new Promise<Frame>((resolve, reject) => {
      hello = resolve;
      fail = reject;
    });
    let ready = false;
    sock.onmessage = (e) => {
      if (ready) return onFrame(sock, e.data);
      let f: Frame;
      try {
        f = JSON.parse(String(e.data));
      } catch {
        // Not a Streamer.bot server (e.g. an HTTP page): fail this attempt, not the process (#512).
        return fail(new MessageError("streamerbot.noGreeting"));
      }
      if (f?.request === "Hello") hello(f);
      else onFrame(sock, e.data);
    };
    const helloTimer = timers.setTimeout(
      () => fail(new MessageError("streamerbot.noGreeting")),
      actionTimeoutMs,
    );
    sock.onerror = () => fail(new MessageError("source.unreachable", { ...SERVICE, url }));
    let closed = false;
    sock.onclose = (e) => {
      closed = true;
      for (const done of pendingOf(sock).values())
        done({ status: "error", ok: false, closed: true });
      fail(new MessageError("source.closed", { ...SERVICE, code: e.code }));
      if (ws === sock) {
        ws = undefined;
        offline();
        onClose(e.reason || `code ${e.code}`);
      }
    };
    const close = () => {
      if (ws === sock) {
        ws = undefined;
        offline();
      }
      sock.close();
    };

    try {
      const h = await opened.finally(() => timers.clearTimeout(helloTimer));
      ready = true;
      authed = false;
      if (h.authentication) {
        const password = await opts.secrets.get("streamerbot.password");
        if (!password) throw new FatalConnectionError("source.needsPassword", SERVICE);
        const { salt, challenge } = h.authentication;
        const r = await request(sock, {
          request: "Authenticate",
          authentication: challengeResponse(password, salt, challenge),
        }).catch(() => ({ status: "error", closed: true }));
        // Only a real error reply is fatal; a close or a timeout is a restart in progress, so retry (#512).
        if (r.closed) throw new MessageError("source.connectionClosed", SERVICE);
        if (r.status !== "ok") throw new FatalConnectionError("source.wrongPassword", SERVICE);
        authed = true;
      }
      const subscribe = (events: object) =>
        ok(sock, { request: "Subscribe", events: { ...events, General: ["Custom"] } });
      if (platform === "youtube" && opts.capture?.recording?.())
        // An older Streamer.bot may not know every name: fall back to the mapped ones (#264).
        await subscribe({ YouTube: YOUTUBE_ALL }).catch((e) => {
          console.warn(
            `Streamer.bot refused every YouTube event, subscribing to the mapped ones: ${e}`,
          );
          return subscribe(EVENTS.youtube);
        });
      else await subscribe(EVENTS[platform]);
      await readBridge(sock);
      // Best effort: the account only adds to the UI (e.g. the chat's mention highlight).
      account = accountOf(
        platform,
        await ok(sock, { request: "GetBroadcaster" }).catch(() => undefined),
      );
      // The errors above are swallowed: a socket that died meanwhile is not connected (#512).
      if (closed) throw new MessageError("source.connectionClosed", SERVICE);
      ws = sock;
      return close;
    } catch (err) {
      sock.close();
      throw err;
    }
  }

  const reconnector = createReconnector({ open, timers });

  const unsupported = (): Partial<Record<Action, Message>> => {
    const off = (on: boolean, why: Message) => (on ? undefined : why);
    const connected = ws !== undefined;
    const bridgeWhy =
      platform === "youtube" ? NO_YT_BRIDGE : connected ? off(bridge, NO_BRIDGE) : NOT_CONNECTED;
    const reasons: Partial<Record<Action, Message | undefined>> = {
      readChat: undefined,
      // StatisticsUpdated carries concurrentViewers; Twitch and Kick aren't subscribed to stats yet.
      viewerCount: platform === "youtube" ? undefined : NOT_YET,
      updateStreamInfo: bridgeWhy ?? (bridgeCurrent ? undefined : BRIDGE_OUTDATED),
      // No Kick poll API or CPH method; YouTube is left out until tested (#61).
      polls:
        platform === "twitch"
          ? (bridgeWhy ?? (bridgeCurrent ? undefined : BRIDGE_OUTDATED))
          : TWITCH_ONLY,
      sendMessage: connected ? off(authed, NO_AUTH) : NOT_CONNECTED,
      replyMessage: bridgeWhy,
      deleteMessage: bridgeWhy,
      timeout: bridgeWhy,
      ban: bridgeWhy,
    };
    if (platform === "donations")
      for (const k of Object.keys(reasons)) reasons[k as Action] = DONATIONS_ONLY;
    return Object.fromEntries(Object.entries(reasons).filter(([, v]) => v)) as Partial<
      Record<Action, Message>
    >;
  };

  const ensure = (action: Action) => {
    const why = unsupported()[action];
    if (why || !ws) {
      const { code, params } = why ?? NOT_CONNECTED;
      throw new MessageError(code as MessageCode, params);
    }
    return ws;
  };

  const native = (id: string) =>
    id.startsWith(`${platform}:`) ? id.slice(platform.length + 1) : id;

  const throttle = async () => {
    const now = Date.now();
    const at = Math.max(now, nextSendAt);
    nextSendAt = at + sendIntervalMs;
    if (at > now) await new Promise<void>((r) => timers.setTimeout(r, at - now));
  };

  /** Runs one bridge op on `sock` and resolves with its result broadcast. */
  async function doBridge(sock: Socket, op: string, extra: Record<string, string>) {
    // Results are broadcast to every connection: the platform prefix keeps instances apart.
    const id = `${platform}-${Date.now()}-${++seq}`;
    const pending = pendingOf(sock);
    const result = wait<Frame>(
      (done) => {
        pending.set(`bridge:${id}`, done);
        return () => pending.delete(`bridge:${id}`);
      },
      actionTimeoutMs,
      () => new MessageError("streamerbot.bridgeTimeout", { action: BRIDGE_ACTION }),
    );
    result.catch(() => {}); // awaited below; avoid an unhandled rejection if DoAction throws first
    await ok(sock, {
      request: "DoAction",
      action: { name: BRIDGE_ACTION },
      args: { hd_id: id, hd_op: op, hd_platform: platform, hd_bot: "false", ...extra },
    });
    return result;
  }

  async function callBridge(action: Action, op: string, args: () => Record<string, string>) {
    const sock = ensure(action);
    const r = await doBridge(sock, op, args());
    // The CPH calls return only true/false: a refusal has no reason (spike #3).
    if (r.closed) throw new MessageError("source.connectionClosed", SERVICE);
    if (!r.ok)
      throw r.error
        ? new MessageError("error.raw", { text: String(r.error) })
        : new MessageError("streamerbot.actionRefused", { platform, op });
  }

  const purged = (d: { scope: "message"; messageId: string } | { scope: "user"; userId: string }) =>
    out.del.emit({ ...d, platform, sourceId: `${platform}:streamerbot`, timestamp: Date.now() });

  const loginOf = (userId: string) => {
    const login = logins.get(userId);
    if (!login) throw new MessageError("streamerbot.unknownUser");
    return login;
  };

  return {
    id: `${platform}:streamerbot`,
    platform,
    kind: "streamerbot",
    get capabilities(): Capabilities {
      const off = unsupported();
      return {
        readChat: !off.readChat,
        readEvents: true,
        viewerCount: !off.viewerCount,
        sendMessage: !off.sendMessage,
        replyMessage: !off.replyMessage,
        deleteMessage: !off.deleteMessage,
        timeout: !off.timeout,
        ban: !off.ban,
        updateStreamInfo: !off.updateStreamInfo,
        polls: !off.polls,
      };
    },
    get unsupported() {
      return unsupported();
    },
    get account() {
      return account;
    },
    // "Check again" after importing the pack (#191): no reconnect, chat keeps flowing.
    refreshCapabilities: async () => {
      if (ws) await readBridge(ws);
    },
    connect: () => reconnector.connect(),
    disconnect: () => reconnector.disconnect(),
    onStatus: (cb: (s: ConnectionStatus, detail?: Message) => void) => reconnector.onStatus(cb),
    onMessage: out.message.on,
    onEvent: out.event.on,
    onStats: out.stats.on,
    onDelete: out.del.on,
    onStreamInfo: out.info.on,
    onPoll: out.poll.on,
    async sendMessage(text, replyToId) {
      if (replyToId) {
        ensure("replyMessage");
        await throttle();
        return callBridge("replyMessage", "reply", () => ({
          hd_message: text,
          hd_replyId: native(replyToId),
        }));
      }
      const sock = ensure("sendMessage");
      await throttle();
      await ok(sock, {
        request: "SendMessage",
        platform,
        message: text,
        bot: false,
        internal: false,
      });
    },
    // Kick echoes nothing after a moderation call (spike #3), so the bus is told here; Twitch's echo
    // then finds nothing left to remove and the bus drops it (#512).
    async deleteMessage(messageId) {
      await callBridge("deleteMessage", "delete", () => ({ hd_messageId: native(messageId) }));
      purged({ scope: "message", messageId: `${platform}:${native(messageId)}` });
    },
    async timeout(userId, seconds, reason) {
      await callBridge("timeout", "timeout", () => ({
        hd_user: loginOf(userId),
        hd_duration: String(seconds),
        hd_reason: reason ?? "",
      }));
      purged({ scope: "user", userId });
    },
    async ban(userId, reason) {
      await callBridge("ban", "ban", () => ({ hd_user: loginOf(userId), hd_reason: reason ?? "" }));
      purged({ scope: "user", userId });
    },
    async updateStreamInfo({ title, category }) {
      if (title !== undefined)
        await callBridge("updateStreamInfo", "setTitle", () => ({ hd_title: title }));
      if (category !== undefined)
        await callBridge("updateStreamInfo", "setCategory", () => ({ hd_category: category }));
    },
    // The pack ops are named like the actions. A refusal has no reason (the CPH calls return true/false
    // or nothing): say what Twitch refuses for.
    poll: (a: PollAction) =>
      callBridge(
        "polls",
        a.op,
        (): Record<string, string> =>
          "title" in a
            ? {
                hd_title: a.title,
                hd_choices: a.choices.join("\n"),
                hd_duration: String(a.duration),
                hd_points: String(("pointsPerVote" in a && a.pointsPerVote) || 0),
              }
            : { hd_pollId: a.id, ...("winningId" in a ? { hd_winningId: a.winningId } : {}) },
      ).catch((e) => {
        throw e instanceof MessageError && e.msg.code === "streamerbot.actionRefused"
          ? new MessageError("polls.refused")
          : e;
      }),
  };
}
