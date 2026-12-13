// SPDX-License-Identifier: AGPL-3.0-only
// Local API (BRIEF §3, #22): WebSocket stream of bus output + REST for actions and configuration.
// Runs on @hono/node-server, which works under Bun and Node (spike #9), so no `Bun.*` here.
import type { AddressInfo } from "node:net";
import { type HttpBindings, serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { createNodeWebSocket } from "@hono/node-ws";
import {
  AlertConfig,
  type ConnectionStatus,
  type DataSource,
  type Message,
  Platform,
  StreamInfo,
  type Unsubscribe,
} from "@hypedesk/shared";
import { neutral, toCss } from "@hypedesk/theme-kit";
import { Hono } from "hono";
import { z } from "zod";
import pkg from "../../package.json" with { type: "json" };
import { createAlertQueue, DEFAULT_ALERT_CONFIG } from "../alerts/index.ts";
import type { Bus } from "../bus/index.ts";
import { type Db, settings } from "../db/index.ts";
import { createGoals, type Goals } from "../goals/index.ts";
import { errorBody } from "../messages.ts";
import { SECRET_NAMES, type SecretStore } from "../secrets/index.ts";
import { createSession } from "../session/index.ts";
import { detectSources } from "../sources/detect/index.ts";
import type { SourceStartup } from "../sources/startup.ts";
import { BRIDGE_PACK } from "../sources/streamerbot/bridge/pack.generated.ts";
import { BRIDGE_ACTION } from "../sources/streamerbot/index.ts";
import { createStreamInfo, type StreamInfoStore } from "../stream-info/index.ts";
import { activeTheme, themeRoutes } from "../themes/index.ts";
import { createWidgets } from "../widgets/index.ts";
import { startWidgetServer, type WidgetServer } from "../widgets/server.ts";
import { alertRoutes } from "./alerts.ts";
import { captureRoutes } from "./captures.ts";
import { DASHBOARD_DIR, dashboardRoutes } from "./dashboard.ts";
import { goalRoutes } from "./goals.ts";
import { layoutRoutes } from "./layouts.ts";
import { mediaRoutes } from "./media.ts";
import { onboardingRoutes } from "./onboarding.ts";
import { overlayRoutes } from "./overlay.ts";
import { streamInfoRoutes } from "./stream-info.ts";
import { widgetRoutes } from "./widgets.ts";

export interface ApiOptions {
  bus: Bus;
  secrets: SecretStore;
  /** 0 picks a free port (tests). */
  port: number;
  /** Extra browser origins allowed besides the core's own (e.g. the Vite dev server). */
  allowedOrigins?: string[];
  /** Local source auto-detection for onboarding (#33). */
  detect?: typeof detectSources;
  /** Persistence for configuration routes: named layouts (#40), themes (#41). Without it they are not served. */
  db?: Db;
  /** Dashboard build served at `/` (#166). */
  dashboardDir?: string;
  /** Which sources start with the core (#161). */
  startup?: Pick<SourceStartup, "available" | "enabled" | "setEnabled" | "secretChanged">;
  /** Folder of the raw captures and session recordings (#206, #264), shown in Settings. */
  capturesDir?: string;
  /** Applies the session recording switch (#264). */
  onRecording?: (on: boolean) => Promise<void>;
  /** TikTok Go Live routes (#76), mounted at /api/golive. */
  golive?: Hono;
  /**
   * Overlay widgets (#308): installed into this folder and served from their own origin on
   * `widgetPort` (default 4849; 0 picks a free one). Not served without it.
   */
  widgets?: {
    dir: string;
    port: number;
    officialDir?: string;
    mediaDir?: string;
    /** How long a preview session lives without a socket (tests). */
    previewTtlMs?: number;
  };
  /** In-app updater routes (#227), mounted at /api/update. Packaged Windows build only. */
  update?: Hono;
  /** Stops the whole core (#244), called once `POST /api/shutdown` has answered. Not served without it. */
  shutdown?: () => void;
}

export interface ApiServer {
  port: number;
  address: string;
  /** Tracks status for `GET /api/sources`, the WebSocket and manual reconnect. Bus wiring is separate. */
  addSource(source: DataSource): Unsubscribe;
  /** The widget origin's port (#308), when widgets are served. */
  widgetPort?: number;
  /** Stream info (#311), for what no source carries (the TikTok Go Live title and category). */
  streamInfo: StreamInfoStore;
  goals: Goals;
  close(): Promise<void>;
}

const HOST = "127.0.0.1";
const ALERTS_KEY = "alerts.config";
const STREAM_INFO_KEY = "streamInfo";
const LOOPBACK_NAMES = new Set(["127.0.0.1", "localhost"]);

const hostname = (host: string) => {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return "";
  }
};

type Action = {
  body: z.ZodType;
  allowed: (s: DataSource, b: never) => boolean;
  run: (s: DataSource, b: never) => Promise<void> | undefined;
};
const action = <S extends z.ZodType>(
  body: S,
  allowed: (s: DataSource, b: z.infer<S>) => boolean,
  run: (s: DataSource, b: z.infer<S>) => Promise<void> | undefined,
): Action => ({ body, allowed, run }) as Action;

const reason = z.string().max(500).optional();
const ACTIONS: Record<string, Action> = {
  send: action(
    z.object({ text: z.string().min(1).max(2000), replyToId: z.string().min(1).optional() }),
    (s, b) =>
      !!s.sendMessage && (b.replyToId ? s.capabilities.replyMessage : s.capabilities.sendMessage),
    (s, b) => s.sendMessage?.(b.text, b.replyToId),
  ),
  delete: action(
    z.object({ messageId: z.string().min(1) }),
    (s) => !!s.deleteMessage && s.capabilities.deleteMessage,
    (s, b) => s.deleteMessage?.(b.messageId),
  ),
  timeout: action(
    z.object({ userId: z.string().min(1), seconds: z.number().int().positive(), reason }),
    (s) => !!s.timeout && s.capabilities.timeout,
    (s, b) => s.timeout?.(b.userId, b.seconds, b.reason),
  ),
  ban: action(
    z.object({ userId: z.string().min(1), reason }),
    (s) => !!s.ban && s.capabilities.ban,
    (s, b) => s.ban?.(b.userId, b.reason),
  ),
};

const SourceSelection = z.object({
  read: z.string().min(1).nullable().optional(),
  action: z.string().min(1).nullable().optional(),
});
const SecretName = z.enum(SECRET_NAMES);
const SecretValue = z.object({ value: z.string().min(1) });
const StartupSelection = z.object({ enabled: z.array(z.string().min(1)).max(50) });

export async function startApi({
  bus,
  secrets,
  port,
  allowedOrigins = [],
  detect = detectSources,
  db,
  dashboardDir = DASHBOARD_DIR,
  startup,
  capturesDir,
  onRecording,
  golive,
  widgets: widgetOptions,
  update,
  shutdown,
}: ApiOptions): Promise<ApiServer> {
  const app = new Hono();
  const startedAt = new Date().toISOString();
  const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });

  type SourceEntry = { source: DataSource; status: ConnectionStatus; detail?: Message };
  const sources = new Map<string, SourceEntry>();
  const selection: Partial<Record<Platform, { read?: string; action?: string }>> = {};
  const clients = new Set<(frame: string) => void>();
  const broadcast = (type: string, data: unknown) => {
    const frame = JSON.stringify({ type, data });
    for (const send of clients) send(frame);
  };
  // Capabilities and their reasons change with the connection (e.g. Streamer.bot auth), so every
  // status frame carries the current ones.
  const sourceState = ({ source: s, status, detail }: SourceEntry) => ({
    capabilities: s.capabilities,
    ...(s.unsupported && Object.keys(s.unsupported).length ? { unsupported: s.unsupported } : {}),
    ...(s.account ? { account: s.account } : {}),
    status,
    ...(detail ? { detail } : {}),
  });
  const statusFrame = (id: string) => {
    const e = sources.get(id);
    return e && { sourceId: id, ...sourceState(e) };
  };

  // Session replay (#153): sent to each new client before it joins the live stream.
  const session = createSession(bus);
  // Alert queue (#59): a stored config that no longer validates falls back to the defaults.
  const stored = AlertConfig.safeParse(db && (await settings(db).get(ALERTS_KEY)));
  // Overlay widgets (#308): open widgets that hold alerts decide how long one stays on screen.
  let widgetServer: WidgetServer | undefined;
  const alerts = createAlertQueue(bus, {
    config: stored.success ? stored.data : DEFAULT_ALERT_CONFIG,
    onChange: (state) => {
      broadcast("alerts", state);
      widgetServer?.alerts(state);
    },
    duration: () => widgetServer?.holdMs(),
  });
  // Stream info (#311): saved on every change, so the last known values survive a restart.
  const savedInfo = StreamInfo.safeParse(db && (await settings(db).get(STREAM_INFO_KEY)));
  let saving = Promise.resolve();
  const streamInfo = createStreamInfo({
    bus,
    initial: savedInfo.success ? savedInfo.data : undefined,
    onChange: (s) => {
      broadcast("streamInfo", s);
      widgetServer?.broadcast("streamInfo", s);
      if (db)
        saving = saving
          .then(() => settings(db).set(STREAM_INFO_KEY, s))
          // Background save: the live state is already broadcast; it only matters after a restart.
          .catch((e) => console.error("Saving stream info failed:", e));
    },
  });
  // Goals (#310): counted from the bus, stored by the goals module itself.
  const goals = await createGoals({
    bus,
    db,
    onChange: (g) => {
      broadcast("goals", g);
      widgetServer?.broadcast("goals", g);
    },
  });
  const offs = [
    session.close,
    alerts.close,
    streamInfo.close,
    bus.onMessage((m) => broadcast("message", m)),
    bus.onEvent((e) => broadcast("event", e)),
    bus.onStats((s) => broadcast("stats", s)),
    bus.onDelete((deletion, affected) => broadcast("delete", { deletion, affected })),
  ];

  // DNS rebinding: a rebound page sends its own domain as Host. CSRF / cross-site WebSocket:
  // browsers send Origin on cross-origin writes and on every WebSocket handshake.
  app.use("*", async (c, next) => {
    const host = c.req.header("host") ?? "";
    if (!LOOPBACK_NAMES.has(hostname(host))) return c.json({ error: "forbidden_host" }, 403);
    const origin = c.req.header("origin");
    if (origin !== undefined && origin !== `http://${host}` && !allowedOrigins.includes(origin))
      return c.json({ error: "forbidden_origin" }, 403);
    // Forces a CORS preflight (never answered) for any cross-site write.
    if (
      !["GET", "HEAD"].includes(c.req.method) &&
      !c.req.header("content-type")?.startsWith("application/json")
    )
      return c.json({ error: "json_required" }, 415);
    await next();
  });

  const body = async <S extends z.ZodType>(req: Request, schema: S) =>
    schema.safeParse(await req.json().catch(() => undefined));

  app.get(
    "/api/ws",
    upgradeWebSocket(() => {
      let send: ((frame: string) => void) | undefined;
      return {
        onOpen: (_e, ws) => {
          send = (frame) => ws.send(frame);
          clients.add(send);
          for (const id of sources.keys())
            ws.send(JSON.stringify({ type: "status", data: statusFrame(id) }));
          for (const f of session.frames()) ws.send(JSON.stringify({ ...f, replay: true }));
          ws.send(JSON.stringify({ type: "alerts", data: alerts.state() }));
          ws.send(JSON.stringify({ type: "streamInfo", data: streamInfo.state(), replay: true }));
          ws.send(JSON.stringify({ type: "goals", data: goals.list(), replay: true }));
        },
        onClose: () => {
          if (send) clients.delete(send);
        },
      };
    }),
  );

  // A second start (#244) and the desktop app tell a running HypeDesk from another program here.
  app.get("/api/health", (c) =>
    c.json({ app: "hypedesk", version: pkg.version, pid: process.pid, startedAt }),
  );

  if (shutdown)
    app.post("/api/shutdown", (c) => {
      // Besides the guard above (loopback Host, same Origin, JSON only): the peer itself must be
      // local, and a custom header no cross-site form or simple fetch can send.
      const peer = getConnInfo(c).remote.address ?? "";
      if (c.req.header("x-hypedesk") !== "1" || !/^(127\.|::1$|::ffff:127\.)/.test(peer))
        return c.json({ error: "forbidden" }, 403);
      // After the answer is flushed: stopping closes every connection, this one included.
      (c.env as HttpBindings).outgoing.once("finish", shutdown);
      return c.body(null, 202);
    });

  app.get("/api/sources", (c) =>
    c.json(
      [...sources.values()].map((e) => ({
        id: e.source.id,
        platform: e.source.platform,
        kind: e.source.kind,
        ...sourceState(e),
      })),
    ),
  );

  app.get("/api/detect", async (c) => c.json(await detect()));

  app.post("/api/sources/:id/reconnect", async (c) => {
    const entry = sources.get(c.req.param("id"));
    if (!entry) return c.json({ error: "unknown_source" }, 404);
    try {
      await entry.source.disconnect();
      await entry.source.connect();
    } catch (error) {
      return c.json(errorBody(error), 502);
    }
    return c.body(null, 204);
  });

  // HypeDesk Bridge action pack (#191, spike #3): the import string, the .sb file, and "Check again".
  app.get("/api/streamerbot/bridge", (c) => c.text(BRIDGE_PACK));
  app.get("/api/streamerbot/bridge.sb", (c) =>
    c.body(BRIDGE_PACK, 200, {
      "content-type": "application/octet-stream",
      "content-disposition": 'attachment; filename="HypeDeskBridge.sb"',
    }),
  );
  app.post("/api/streamerbot/bridge/check", async (c) => {
    // Twitch and Kick are the platforms the pack serves (YouTube and donations never have it).
    const list = [...sources.values()]
      .map((e) => e.source)
      .filter((s) => s.kind === "streamerbot" && ["twitch", "kick"].includes(s.platform));
    for (const s of list) {
      // A failed GetActions keeps the last known state; the source reports its own errors.
      await s.refreshCapabilities?.().catch(() => undefined);
      broadcast("status", statusFrame(s.id));
    }
    const installed = list.some((s) => s.capabilities.deleteMessage);
    const status: Message = installed
      ? { code: "streamerbot.bridgeInstalled", params: { action: BRIDGE_ACTION } }
      : (list
          .map((s) => s.unsupported?.deleteMessage)
          .find((m) => m?.code === "streamerbot.noBridge") ?? {
          code: "source.notConnected",
          params: { service: "Streamer.bot" },
        });
    return c.json({ installed, status });
  });

  app.post("/api/actions/:platform/:action", async (c) => {
    const act = ACTIONS[c.req.param("action")];
    if (!act) return c.json({ error: "unknown_action" }, 404);
    const platform = Platform.safeParse(c.req.param("platform"));
    const parsed = await body(c.req.raw, act.body);
    if (!platform.success) return c.json({ error: "invalid_platform" }, 400);
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    const source = bus.actionSource(platform.data);
    if (!source) return c.json({ error: "no_action_source" }, 404);
    if (!act.allowed(source, parsed.data as never)) return c.json({ error: "unsupported" }, 501);
    try {
      await act.run(source, parsed.data as never);
    } catch (error) {
      return c.json(errorBody(error), 502);
    }
    return c.body(null, 204);
  });

  app.get("/api/config", async (c) => {
    const status: Record<string, "set" | "not set"> = {};
    for (const name of SECRET_NAMES) status[name] = await secrets.status(name);
    return c.json({
      sources: selection,
      secrets: { persistent: secrets.persistent, status },
      ...(startup ? { startup: { available: startup.available, enabled: startup.enabled() } } : {}),
    });
  });

  app.put("/api/config/startup", async (c) => {
    const parsed = await body(c.req.raw, StartupSelection);
    if (!startup || !parsed.success) return c.json({ error: "invalid_request" }, 400);
    if (parsed.data.enabled.some((id) => !startup.available.includes(id)))
      return c.json({ error: "unknown_source" }, 400);
    await startup.setEnabled(parsed.data.enabled);
    return c.body(null, 204);
  });

  app.put("/api/config/sources/:platform", async (c) => {
    const platform = Platform.safeParse(c.req.param("platform"));
    const parsed = await body(c.req.raw, SourceSelection);
    if (!platform.success || !parsed.success) return c.json({ error: "invalid_request" }, 400);
    const p = platform.data;
    const current = { ...selection[p] };
    for (const key of ["read", "action"] as const) {
      const value = parsed.data[key];
      if (value === undefined) continue;
      (key === "read" ? bus.setReadSource : bus.setActionSource)(p, value ?? undefined);
      if (value === null) delete current[key];
      else current[key] = value;
    }
    if (Object.keys(current).length) selection[p] = current;
    else delete selection[p];
    return c.body(null, 204);
  });

  // Write-only: no route ever returns a secret value.
  app.put("/api/secrets/:name", async (c) => {
    const name = SecretName.safeParse(c.req.param("name"));
    const parsed = await body(c.req.raw, SecretValue);
    if (!name.success || !parsed.success) return c.json({ error: "invalid_request" }, 400);
    await secrets.set(name.data, parsed.data.value);
    await startup?.secretChanged(name.data);
    return c.body(null, 204);
  });

  app.delete("/api/secrets/:name", async (c) => {
    const name = SecretName.safeParse(c.req.param("name"));
    if (!name.success) return c.json({ error: "invalid_request" }, 400);
    await secrets.delete(name.data);
    await startup?.secretChanged(name.data);
    return c.body(null, 204);
  });

  // Per-widget OBS sources reload what changed (#262).
  if (db)
    app.route(
      "/api/layouts",
      layoutRoutes(db, (id) => broadcast("changed", { what: "layouts", id })),
    );
  if (db)
    app.route(
      "/api/themes",
      themeRoutes(db, {
        onChange: () => {
          broadcast("changed", { what: "theme" });
          // Widget pages carry the theme's CSS variables (#312).
          widgetServer?.broadcast("reload", undefined);
        },
      }),
    );
  const widgets =
    widgetOptions &&
    createWidgets({
      dir: widgetOptions.dir,
      officialDir: widgetOptions.officialDir,
      onChange: (change) => widgetServer?.changed(change),
    });
  if (widgets && widgetOptions) {
    const STORE_KEY = "widgets.store";
    widgetServer = await startWidgetServer({
      widgets,
      bus,
      port: widgetOptions.port,
      mediaDir: widgetOptions.mediaDir,
      previewTtlMs: widgetOptions.previewTtlMs,
      theme: async () => toCss(db ? await activeTheme(db) : neutral),
      replay: () => session.frames(),
      extras: () => ({
        // The accounts the connected sources read as, per platform.
        channel: Object.fromEntries(
          [...sources.values()].flatMap((e) =>
            e.status === "connected" && e.source.account
              ? [[e.source.platform, e.source.account]]
              : [],
          ),
        ),
        currency: { code: "USD", symbol: "$" },
        streamInfo: streamInfo.state(),
        goals: goals.list(),
      }),
      release: (play) => alerts.release(play),
      store: db && {
        load: () => settings(db).get(STORE_KEY),
        save: (all) => settings(db).set(STORE_KEY, all),
      },
    });
    app.route(
      "/api/widgets",
      widgetRoutes(widgets, {
        origin: `http://${HOST}:${widgetServer.port}`,
        button: widgetServer.button,
        preview: widgetServer.preview,
      }),
    );
  }
  app.route(
    "/api/alerts",
    alertRoutes(
      {
        ...alerts,
        // Widgets hear about a skip (`event:skip`).
        skip: () => {
          const play = alerts.state().current?.play;
          alerts.skip();
          if (play !== undefined) widgetServer?.skip(play);
        },
      },
      async (c) => {
        if (db) await settings(db).set(ALERTS_KEY, c);
      },
    ),
  );
  app.route("/api/stream-info", streamInfoRoutes(streamInfo));
  app.route("/api/goals", goalRoutes(goals));
  if (db) app.route("/api/onboarding", onboardingRoutes(db));
  if (db) app.route("/api/captures", captureRoutes(db, { dir: capturesDir, onRecording }));
  if (golive) app.route("/api/golive", golive);
  if (update) app.route("/api/update", update);
  if (widgetOptions?.mediaDir) app.route("/api/media", mediaRoutes(widgetOptions.mediaDir));
  app.route(
    "/overlay",
    overlayRoutes((widgetId) => {
      const first = widgets?.instances(widgetId)[0];
      return first && widgetServer && `http://${HOST}:${widgetServer.port}/w/${first.id}/`;
    }),
  );
  const dashboard = dashboardRoutes(
    dashboardDir,
    widgetServer && `http://${HOST}:${widgetServer.port}`,
  );
  if (dashboard) app.route("/", dashboard);

  const server = await new Promise<ReturnType<typeof serve>>((resolve, reject) => {
    const s = serve({ fetch: app.fetch, port, hostname: HOST }, () => resolve(s));
    s.once("error", reject);
  });
  injectWebSocket(server);
  const address = server.address() as AddressInfo;

  return {
    port: address.port,
    address: address.address,
    ...(widgetServer ? { widgetPort: widgetServer.port } : {}),
    addSource(source) {
      sources.set(source.id, { source, status: "disconnected" });
      const off = source.onStatus((status, detail) => {
        sources.set(source.id, { source, status, ...(detail ? { detail } : {}) });
        broadcast("status", statusFrame(source.id));
      });
      return () => {
        off();
        if (sources.get(source.id)?.source === source) sources.delete(source.id);
      };
    },
    streamInfo,
    goals,
    close: async () => {
      await widgetServer?.close();
      await goals.close();
      await new Promise<void>((resolve) => {
        for (const off of offs) off();
        clients.clear();
        server.close(() => void saving.then(resolve));
        (server as { closeAllConnections?: () => void }).closeAllConnections?.();
      });
    },
  };
}
