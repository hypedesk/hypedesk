// SPDX-License-Identifier: AGPL-3.0-only
// The widget origin (BRIEF §6, #308): a second listener, by default 127.0.0.1:4849, so third-party
// widget code never runs on the core's origin and can never call its API. It serves only the
// installed widgets' files per instance, the runtime, the media library and a read-only WebSocket.
// Writable: releasing the alert hold and the widget key-value store, nothing else.
// Protocol agreed with #309 (`@hypedesk/overlay-runtime`).
import { randomBytes } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { createNodeWebSocket } from "@hono/node-ws";
import * as overlayRuntime from "@hypedesk/overlay-runtime";
import { MEDIA_TYPES } from "@hypedesk/overlay-runtime";
import type {
  Alert,
  AlertState,
  ChatMessage,
  MessageDeletion,
  StreamEvent,
} from "@hypedesk/shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Bus } from "../bus/index.ts";
import type { SessionFrame } from "../session/index.ts";
import { closeClients } from "../ws-close.ts";
import { ALLOWED_TYPES, extension, safePath } from "./files.ts";
import type { WidgetChange, Widgets } from "./index.ts";
import { type Context, fill, placeholders, widgetCsp, widgetPage } from "./page.ts";

export const DEFAULT_WIDGET_PORT = 4849;
const HOST = "127.0.0.1";
const LOOPBACK_NAMES = new Set(["127.0.0.1", "localhost"]);
export const STORE_KEY = /^[A-Za-z0-9_.-]{1,64}$/;
export const MAX_STORE_VALUE = 64 * 1024;
export const MAX_STORE_TOTAL = 1024 * 1024;
/** WebSocket close code: the instance does not exist (any more); the runtime stops reconnecting. */
export const CLOSE_UNKNOWN = 4404;
/** A preview session ends this long after it has no socket (or never got one): a page reload fits. */
export const PREVIEW_TTL_MS = 30_000;

/** The browser bundle from #309; until it ships, /runtime.js answers 503. */
const runtimeScript = () =>
  (overlayRuntime as unknown as { RUNTIME_SCRIPT?: string }).RUNTIME_SCRIPT;

/** What the page gets in its `load` frame besides the instance and its settings. */
export interface LoadExtras {
  channel: Record<string, { login: string; displayName?: string }>;
  currency: { code: string; symbol: string };
  streamInfo?: unknown;
  goals?: unknown;
}

export interface WidgetServerOptions {
  widgets: Widgets;
  bus: Pick<Bus, "onEvent" | "onMessage" | "onDelete" | "onStats">;
  /** 0 picks a free port (tests). */
  port: number;
  /** The user's media library, served at /library (`library:<path>` media values). */
  mediaDir?: string;
  /** The active theme as CSS (`:root { --… }`), put in every page before widget.css (#312). */
  theme?: () => Promise<string>;
  /** Session replay sent before `load` (#153). */
  replay?: () => SessionFrame[];
  extras?: () => LoadExtras;
  /** Every holding instance resumed (or left) before `widgetDuration`: end the alert. */
  release?: (play: number) => void;
  /** The widget key-value store, persisted elsewhere; in memory without it. */
  store?: { load(): Promise<unknown>; save(all: Record<string, unknown>): Promise<void> };
  /** How long a preview session lives without a socket (tests). */
  previewTtlMs?: number;
}

/** The editor's preview sessions (BRIEF §6, v25): sockets outside the alert queue. */
export interface PreviewSessions {
  /** Opens a session for an instance; undefined when the instance does not exist. */
  open(instanceId: string): string | undefined;
  /** Ends it and closes its sockets; false when unknown. */
  close(instanceId: string, token: string): boolean;
  /** Sends an `alert` frame to that session's sockets only; false when unknown. */
  test(instanceId: string, token: string, alert: Alert): boolean;
  /**
   * The editor's draft (#411): instance settings that stand in for the saved ones in that session
   * only. Its sockets get `settings`, or `reload` when a changed field is used in a `{{field}}`
   * placeholder (the page is then rendered with the draft). False when unknown; throws a
   * WidgetError when invalid.
   */
  draft(instanceId: string, token: string, data: Record<string, unknown>): boolean;
}

export interface WidgetServer {
  port: number;
  /** Sends a frame to every open widget page. */
  broadcast(type: string, data: unknown): void;
  /** The alert queue changed: a new play goes out as an `alert` frame. */
  alerts(state: AlertState): void;
  /** The dashboard skipped the current alert. */
  skip(play: number): void;
  /** How long the open widgets hold an alert: the longest `widgetDuration`; undefined when none. */
  holdMs(): number | undefined;
  /** Sends `widget-button` to an instance. */
  button(instanceId: string, field: string, value: string): void;
  changed(change: WidgetChange): void;
  preview: PreviewSessions;
  close(): Promise<void>;
}

const noRaw = <T extends { raw?: unknown }>({ raw: _, ...rest }: T) => rest as T;

export async function startWidgetServer({
  widgets,
  bus,
  port,
  mediaDir,
  theme = async () => "",
  replay = () => [],
  extras = () => ({ channel: {}, currency: { code: "USD", symbol: "$" } }),
  release = () => {},
  store: persisted,
  previewTtlMs = PREVIEW_TTL_MS,
}: WidgetServerOptions): Promise<WidgetServer> {
  const app = new Hono();
  const { injectWebSocket, upgradeWebSocket, wss } = createNodeWebSocket({ app });

  type Socket = {
    instance: string;
    /** The preview session's token: no queue alerts, no hold. */
    preview?: string;
    send: (frame: string) => void;
    /** `CLOSE_UNKNOWN` unless given: the instance or preview session is gone. */
    close: (code?: number) => void;
  };
  const sockets = new Set<Socket>();
  const frame = (type: string, data?: unknown) =>
    JSON.stringify(data === undefined ? { type } : { type, data });
  const broadcast = (type: string, data?: unknown, only?: (s: Socket) => boolean) => {
    const f = frame(type, data);
    for (const s of sockets) if (!only || only(s)) s.send(f);
  };
  const live = (s: Socket) => s.preview === undefined;
  /** Instances open on stream: preview sockets never count. */
  const open = () => new Set([...sockets].filter(live).map((s) => s.instance));

  // Preview sessions: token → instance. A session without sockets ends after `previewTtlMs`.
  const previews = new Map<
    string,
    { instance: string; timer?: ReturnType<typeof setTimeout>; draft?: Record<string, unknown> }
  >();
  const session = (instance: string, token: string | undefined) => {
    const p = token === undefined ? undefined : previews.get(token);
    return p?.instance === instance ? p : undefined;
  };
  const endPreview = (token: string) => {
    clearTimeout(previews.get(token)?.timer);
    previews.delete(token);
    for (const s of [...sockets]) if (s.preview === token) s.close();
  };
  /** What a page sees: its preview session's draft, or the saved settings. */
  const fieldData = (instance: string, token?: string) => {
    const draft = token === undefined ? undefined : previews.get(token)?.draft;
    try {
      return widgets.fieldData(instance, draft);
    } catch {
      // The widget was reinstalled with other fields: the old draft no longer fits, show the saved.
      return widgets.fieldData(instance);
    }
  };
  const idle = (token: string) => {
    const p = previews.get(token);
    if (!p || [...sockets].some((s) => s.preview === token)) return;
    clearTimeout(p.timer);
    p.timer = setTimeout(() => previews.delete(token), previewTtlMs);
  };

  // Alert hold (#59, #313): every open instance with widgetDuration > 0 holds the current alert
  // until it resumes; the queue moves on after the slowest one or the longest widgetDuration.
  const holdSeconds = (instance: string) => {
    try {
      const d = widgets.fieldData(instance).widgetDuration;
      return typeof d === "number" && d > 0 ? d : 0;
    } catch {
      return 0;
    }
  };
  let play = 0;
  let holding = new Set<string>();
  const resumed = (instance: string, p: number) => {
    if (p !== play || !holding.delete(instance) || holding.size) return;
    release(p);
  };

  // Key-value store (HypeDesk.store), one per user.
  let store: Record<string, unknown> = {};
  const loaded = await persisted?.load().catch(() => undefined);
  if (loaded && typeof loaded === "object" && !Array.isArray(loaded))
    store = loaded as Record<string, unknown>;
  let saving = Promise.resolve();

  const offs = [
    bus.onEvent((e: StreamEvent) => broadcast("event", noRaw(e))),
    bus.onMessage((m: ChatMessage) => broadcast("message", noRaw(m))),
    bus.onDelete((d: MessageDeletion) => broadcast("delete", d)),
    bus.onStats((s) => broadcast("stats", s)),
  ];

  // DNS rebinding: only loopback Host names. Cross-site pages: a write or a WebSocket must come
  // from this origin, and writes must be JSON so a form or simple fetch cannot send them.
  app.use("*", async (c, next) => {
    const host = c.req.header("host") ?? "";
    let name = "";
    try {
      name = new URL(`http://${host}`).hostname;
    } catch {}
    if (!LOOPBACK_NAMES.has(name)) return c.text("Forbidden", 403);
    const origin = c.req.header("origin");
    const write = !["GET", "HEAD"].includes(c.req.method);
    const upgrade = c.req.header("upgrade")?.toLowerCase() === "websocket";
    if ((write || upgrade) && origin !== undefined && origin !== `http://${host}`)
      return c.text("Forbidden", 403);
    if (write && !c.req.header("content-type")?.startsWith("application/json"))
      return c.text("Unsupported Media Type", 415);
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Cache-Control", "no-store");
  });

  app.get("/runtime.js", (c) => {
    const script = runtimeScript();
    if (script === undefined) return c.text("Runtime not available", 503);
    c.header("content-type", ALLOWED_TYPES.js);
    return c.body(script);
  });

  const file = (dir: string, path: string) => {
    try {
      const full = join(dir, path);
      return statSync(full).isFile() ? readFileSync(full) : undefined;
    } catch {
      return undefined;
    }
  };
  // Encoded segments are decoded one by one, so %2F and %2E%2E are checked like the real thing.
  const rest = (url: string, prefix: string) => {
    const encoded = new URL(url).pathname.slice(prefix.length);
    try {
      const path = encoded.split("/").map(decodeURIComponent).join("/");
      return safePath(path) ? path : undefined;
    } catch {
      return undefined;
    }
  };

  app.get("/library/*", (c) => {
    const path = rest(c.req.url, "/library/");
    const ext = path && extension(path);
    const media = Object.values(MEDIA_TYPES).flat() as string[];
    const data = mediaDir && path && ext && media.includes(ext) && file(mediaDir, path);
    if (!data || !ext) return c.text("Not found", 404);
    c.header("Content-Security-Policy", "default-src 'none'");
    return c.body(new Uint8Array(data), 200, { "content-type": ALLOWED_TYPES[ext] ?? "" });
  });

  app.get(
    "/w/:instance/ws",
    upgradeWebSocket((c) => {
      const id = c.req.param("instance") ?? "";
      const preview = c.req.query("preview");
      let socket: Socket | undefined;
      return {
        onOpen: (_e, ws) => {
          const instance = widgets.instance(id);
          const widget = instance && widgets.get(instance.widgetId);
          if (!instance || !widget) return ws.close(CLOSE_UNKNOWN, "unknown instance");
          const p = preview === undefined ? undefined : session(id, preview);
          if (preview !== undefined && !p) return ws.close(CLOSE_UNKNOWN, "unknown preview");
          clearTimeout(p?.timer);
          for (const f of replay()) ws.send(JSON.stringify({ ...f, data: f.data, replay: true }));
          ws.send(
            frame("load", {
              instance: { id, name: instance.name, widgetId: instance.widgetId },
              widget: {
                id: widget.manifest.id,
                name: widget.manifest.name,
                version: widget.manifest.version,
              },
              fieldData: fieldData(id, preview),
              ...extras(),
            }),
          );
          socket = {
            instance: id,
            ...(preview === undefined ? {} : { preview }),
            send: (f) => ws.send(f),
            close: (code = CLOSE_UNKNOWN) => ws.close(code),
          };
          sockets.add(socket);
        },
        // Read-only: anything the page sends is ignored.
        onMessage: () => {},
        onClose: () => {
          if (!socket) return;
          sockets.delete(socket);
          if (socket.preview !== undefined) return idle(socket.preview);
          if (!open().has(socket.instance)) resumed(socket.instance, play);
        },
      };
    }),
  );

  // Refuse an oversized body from its Content-Length, or as it streams, before buffering it (#518).
  const tooLarge = (max: number) =>
    bodyLimit({ maxSize: max, onError: (c) => c.json({ error: "too_large" }, 413) });

  app.post("/w/:instance/resume", tooLarge(1024), async (c) => {
    const body = (await c.req.json().catch(() => undefined)) as { play?: unknown } | undefined;
    if (typeof body?.play === "number") resumed(c.req.param("instance"), body.play);
    return c.body(null, 204);
  });

  app.get("/w/:instance/store/:key", (c) => {
    const key = c.req.param("key");
    if (!widgets.instance(c.req.param("instance")))
      return c.json({ error: "unknown_instance" }, 404);
    if (!STORE_KEY.test(key)) return c.json({ error: "invalid_key" }, 400);
    return Object.hasOwn(store, key)
      ? c.json(store[key] as never)
      : c.json({ error: "not_found" }, 404);
  });

  app.put("/w/:instance/store/:key", tooLarge(MAX_STORE_VALUE), async (c) => {
    const key = c.req.param("key");
    if (!widgets.instance(c.req.param("instance")))
      return c.json({ error: "unknown_instance" }, 404);
    if (!STORE_KEY.test(key)) return c.json({ error: "invalid_key" }, 400);
    const text = await c.req.text();
    if (Buffer.byteLength(text) > MAX_STORE_VALUE) return c.json({ error: "too_large" }, 413);
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      return c.json({ error: "invalid_json" }, 400);
    }
    const next = { ...store, [key]: value };
    if (Buffer.byteLength(JSON.stringify(next)) > MAX_STORE_TOTAL)
      return c.json({ error: "too_large" }, 413);
    store = next;
    if (persisted)
      saving = saving
        .then(() => persisted.save(next))
        // Background save: the live value is already in memory and pushed to every page.
        .catch((e) => console.error("Saving the widget store failed:", e));
    broadcast("kvstore", { key, value });
    return c.body(null, 204);
  });

  app.get("/w/:instance", (c) => {
    const url = new URL(c.req.url);
    return c.redirect(`${url.pathname}/${url.search}`, 301);
  });

  app.get("/w/:instance/*", async (c) => {
    const id = c.req.param("instance");
    const instance = widgets.instance(id);
    const widget = instance && widgets.get(instance.widgetId);
    if (!instance || !widget) return c.text("Not found", 404);
    const preview = c.req.query("preview");
    if (preview !== undefined && !session(id, preview)) return c.text("Not found", 404);
    c.header(
      "Content-Security-Policy",
      widgetCsp(widget.manifest.permissions.network, c.req.header("host") ?? ""),
    );
    const encoded = new URL(c.req.url).pathname.slice(`/w/${id}/`.length);
    const filled = (name: string, context: Context) =>
      fill(file(widget.dir, name)?.toString("utf8") ?? "", fieldData(id, preview), context);
    if (encoded === "" || encoded === "index.html") {
      const lang = c.req.query("lang") ?? "en";
      const page = widgetPage(
        filled("widget.html", "html"),
        { instance: { id, name: instance.name, widgetId: instance.widgetId } },
        /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(lang) ? lang : "en",
        await theme().catch(() => ""),
        preview,
      );
      return c.html(page);
    }
    if (encoded === "widget.css" || encoded === "widget.js") {
      c.header("content-type", ALLOWED_TYPES[extension(encoded)]);
      return c.body(filled(encoded, encoded === "widget.js" ? "js" : "css"));
    }
    const path = rest(c.req.url, `/w/${id}/`);
    const ext = path && extension(path);
    const type = ext ? ALLOWED_TYPES[ext] : undefined;
    // ponytail: whole file in memory, no Range; add streaming if big videos stutter in OBS.
    const data = path && type && file(widget.dir, path);
    if (!data) return c.text("Not found", 404);
    return c.body(new Uint8Array(data), 200, { "content-type": type ?? "" });
  });

  app.notFound((c) => c.text("Not found", 404));

  const server = await new Promise<ReturnType<typeof serve>>((resolve, reject) => {
    const s = serve({ fetch: app.fetch, port, hostname: HOST }, () => resolve(s));
    // Bun's EADDRINUSE carries no port, and desktop.ts needs to tell this listener from the core's (#518).
    s.once("error", (e) => reject(Object.assign(e, { port })));
  });
  injectWebSocket(server);

  return {
    port: (server.address() as AddressInfo).port,
    broadcast: (type, data) => broadcast(type, data),
    alerts(state) {
      const current = state.current;
      if (!current || current.play === play) return;
      play = current.play;
      holding = new Set([...open()].filter((i) => holdSeconds(i) > 0));
      broadcast("alert", { alert: current.alert, play }, live);
    },
    skip(p) {
      holding.clear();
      broadcast("skip", { play: p }, live);
    },
    holdMs() {
      const longest = Math.max(0, ...[...open()].map(holdSeconds));
      return longest > 0 ? longest * 1000 : undefined;
    },
    button: (instanceId, field, value) =>
      broadcast("button", { field, value }, (s) => s.instance === instanceId),
    changed(change) {
      const affected = new Set(change.instances);
      if (change.type === "removed") {
        for (const [token, p] of [...previews]) if (affected.has(p.instance)) endPreview(token);
        for (const s of [...sockets]) if (affected.has(s.instance)) s.close();
        for (const i of affected) resumed(i, play);
      } else if (change.type === "reload")
        broadcast("reload", undefined, (s) => affected.has(s.instance));
      else
        for (const i of affected) {
          if (!widgets.instance(i)) continue;
          broadcast(
            "settings",
            { fieldData: widgets.fieldData(i) },
            (s) => s.instance === i && live(s),
          );
          // A preview keeps showing its draft over the new saved settings.
          for (const [token, p] of previews)
            if (p.instance === i)
              broadcast("settings", { fieldData: fieldData(i, token) }, (s) => s.preview === token);
        }
    },
    preview: {
      open(instanceId) {
        if (!widgets.instance(instanceId)) return undefined;
        const token = randomBytes(18).toString("base64url");
        previews.set(token, { instance: instanceId });
        idle(token);
        return token;
      },
      close(instanceId, token) {
        if (!session(instanceId, token)) return false;
        endPreview(token);
        return true;
      },
      test(instanceId, token, alert) {
        if (!session(instanceId, token)) return false;
        // Outside the queue: play 0 is never a queue play, and the runtime never resumes it.
        broadcast("alert", { alert, play: 0 }, (s) => s.preview === token);
        return true;
      },
      draft(instanceId, token, data) {
        const p = session(instanceId, token);
        const widget = widgets.get(widgets.instance(instanceId)?.widgetId ?? "");
        if (!p || !widget) return false;
        const before = fieldData(instanceId, token);
        const after = widgets.fieldData(instanceId, data);
        p.draft = data;
        const used = new Set(
          ["widget.html", "widget.css", "widget.js"].flatMap((name) => [
            ...placeholders(file(widget.dir, name)?.toString("utf8") ?? ""),
          ]),
        );
        const filled = Object.keys(after).some(
          (k) => used.has(k) && JSON.stringify(after[k]) !== JSON.stringify(before[k]),
        );
        if (filled) broadcast("reload", undefined, (s) => s.preview === token);
        else broadcast("settings", { fieldData: after }, (s) => s.preview === token);
        return true;
      },
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const off of offs) off();
        for (const p of previews.values()) clearTimeout(p.timer);
        previews.clear();
        closeClients(wss);
        sockets.clear();
        server.close(() => void saving.then(resolve));
        (server as { closeAllConnections?: () => void }).closeAllConnections?.();
      }),
  };
}
