// SPDX-License-Identifier: AGPL-3.0-only
// UNOFFICIAL: Kick chat over Kick's Pusher app, as used by the kick.com web client. Not a public API; may change.
// Sources: Pusher protocol 7 (https://pusher.com/docs/channels/library_auth_reference/pusher-websockets-protocol/),
// current app key scraped from kick.com every 3 h by https://github.com/RealityRipple/kick-appid (app.json),
// chatroom id from the unofficial https://kick.com/api/v2/channels/<slug> endpoint.
// Plain WHATWG WebSocket + fetch: no pusher-js, no Bun.* APIs.

const KEY_SOURCE = "https://raw.githubusercontent.com/RealityRipple/kick-appid/trunk/app.json";
const FALLBACK = { key: "34bf7a0ff419a2a775b9", cluster: "us2" }; // last known (2026-12-01)

export async function resolvePusherApp(): Promise<{ key: string; cluster: string; from: string }> {
  try {
    const r = await fetch(KEY_SOURCE, { signal: AbortSignal.timeout(5000) });
    const j = (await r.json()) as { PUSHER_APP_ID?: string; PUSHER_CLUSTER?: string };
    if (j.PUSHER_APP_ID && j.PUSHER_CLUSTER) return { key: j.PUSHER_APP_ID, cluster: j.PUSHER_CLUSTER, from: KEY_SOURCE };
  } catch {}
  return { ...FALLBACK, from: "fallback" };
}

export async function resolveChannel(slug: string) {
  const r = await fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(slug)}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`channel lookup ${r.status} ${r.statusText} (${(await r.text()).slice(0, 120)})`);
  const j = (await r.json()) as any;
  return { channelId: Number(j.id), chatroomId: Number(j.chatroom?.id), userId: Number(j.user_id) };
}

export type KickChat = { id: string; chatroomId: number; content: string; createdAt: string; sender: { id: number; username: string; slug: string; identity?: any }; type: string; metadata?: any };

export function connect(opts: {
  key: string; cluster: string; channels: string[];
  onEvent: (channel: string, event: string, data: any, at: number) => void;
  onStatus?: (s: string) => void;
}) {
  let ws: WebSocket | undefined;
  let attempt = 0;
  let pingTimer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const url = `wss://ws-${opts.cluster}.pusher.com/app/${opts.key}?protocol=7&client=js&version=8.4.0&flash=false`;

  const open = () => {
    ws = new WebSocket(url);
    ws.onmessage = (e) => {
      const at = Date.now();
      const msg = JSON.parse(String(e.data));
      // Pusher double-encodes `data` as a JSON string.
      const data = typeof msg.data === "string" ? safeJson(msg.data) : msg.data;
      if (msg.event === "pusher:connection_established") {
        attempt = 0;
        opts.onStatus?.(`connected socket_id=${data.socket_id} activity_timeout=${data.activity_timeout}s`);
        for (const channel of opts.channels) ws!.send(JSON.stringify({ event: "pusher:subscribe", data: { auth: "", channel } }));
        keepAlive((data.activity_timeout ?? 120) * 1000);
      } else if (msg.event === "pusher_internal:subscription_succeeded") opts.onStatus?.(`subscribed ${msg.channel}`);
      else if (msg.event === "pusher:error") opts.onStatus?.(`pusher:error ${JSON.stringify(data)}`);
      else if (msg.event === "pusher:pong") {}
      else opts.onEvent(msg.channel, msg.event, data, at);
      keepAlive();
    };
    ws.onclose = (e) => {
      clearTimeout(pingTimer);
      if (stopped) return;
      // Pusher close codes 4000–4099: don't reconnect; 4100–4199: reconnect after 1 s; 4200–4299: reconnect now.
      const delay = e.code >= 4000 && e.code < 4100 ? -1 : Math.min(30000, 1000 * 2 ** attempt++);
      opts.onStatus?.(`closed code=${e.code} ${e.reason || ""}${delay < 0 ? " (fatal)" : ` → reconnect in ${delay} ms`}`);
      if (delay >= 0) setTimeout(open, delay);
    };
    ws.onerror = () => {};
  };
  let interval = 120000;
  const keepAlive = (ms?: number) => {
    if (ms) interval = ms;
    clearTimeout(pingTimer);
    pingTimer = setTimeout(() => ws?.readyState === 1 && ws.send(JSON.stringify({ event: "pusher:ping", data: {} })), interval);
  };
  open();
  return { close: () => { stopped = true; ws?.close(); }, kill: () => ws?.close(4200, "test: simulated drop") };
}

function safeJson(s: string) {
  try { return JSON.parse(s); } catch { return s; }
}
