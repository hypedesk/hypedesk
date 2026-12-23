// SPDX-License-Identifier: AGPL-3.0-only
// Local API (BRIEF §3, #22): WebSocket stream of bus output + REST for actions and configuration.
// Runs on @hono/node-server, which works under Bun and Node (spike #9), so no `Bun.*` here.
import type { AddressInfo } from "node:net";
import { type HttpBindings, serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { createNodeWebSocket } from "@hono/node-ws";
import { AlertConfig, type DataSource, StreamInfo, type Unsubscribe } from "@hypedesk/shared";
import { neutral, toCss } from "@hypedesk/theme-kit";
import { Hono } from "hono";
import pkg from "../../package.json" with { type: "json" };
import { createAlertQueue, DEFAULT_ALERT_CONFIG } from "../alerts/index.ts";
import type { Bus } from "../bus/index.ts";
import { type Db, settings } from "../db/index.ts";
import { ALERTS_KEY, STREAM_INFO_KEY, WIDGETS_STORE_KEY } from "../db/keys.ts";
import { createGoals, type Goals } from "../goals/index.ts";
import { createPolls } from "../polls/index.ts";
import type { SecretStore } from "../secrets/index.ts";
import { createSession } from "../session/index.ts";
import { detectSources } from "../sources/detect/index.ts";
import type { SourceStartup } from "../sources/startup.ts";
import { createStreamInfo, type StreamInfoStore } from "../stream-info/index.ts";
import { activeTheme } from "../themes/index.ts";
import { createWidgets } from "../widgets/index.ts";
import { startWidgetServer, type WidgetServer } from "../widgets/server.ts";
import { closeClients } from "../ws-close.ts";
import { alertRoutes } from "./alerts.ts";
import { captureRoutes } from "./captures.ts";
import { configRoutes } from "./config.ts";
import { DASHBOARD_DIR, dashboardRoutes } from "./dashboard.ts";
import { globalShortcutRoutes } from "./global-shortcuts.ts";
import { goalRoutes } from "./goals.ts";
import { errorBody } from "./http.ts";
import { layoutRoutes } from "./layouts.ts";
import { mediaRoutes } from "./media.ts";
import { onboardingRoutes } from "./onboarding.ts";
import { overlayRoutes } from "./overlay.ts";
import { pollRoutes } from "./polls.ts";
import { type SourceEntry, sourceRoutes, sourceState } from "./sources.ts";
import { streamInfoRoutes } from "./stream-info.ts";
import { themeRoutes } from "./themes.ts";
import { widgetRoutes } from "./widgets.ts";
import { wsRoutes } from "./ws.ts";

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
  /** OBS widget routes (#62), mounted at /api/obs. */
  obs?: Hono;
  /** Adds a clip marker (#62), for its global shortcut (#232). */
  addMarker?: () => Promise<unknown>;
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
const LOOPBACK_NAMES = new Set(["127.0.0.1", "localhost"]);

const hostname = (host: string) => {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return "";
  }
};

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
  obs,
  addMarker,
  widgets: widgetOptions,
  update,
  shutdown,
}: ApiOptions): Promise<ApiServer> {
  const app = new Hono();
  const startedAt = new Date().toISOString();
  const { injectWebSocket, upgradeWebSocket, wss } = createNodeWebSocket({ app });

  const sources = new Map<string, SourceEntry>();
  const clients = new Set<(frame: string) => void>();
  const broadcast = (type: string, data: unknown) => {
    const frame = JSON.stringify({ type, data });
    for (const send of clients) send(frame);
  };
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
  // Polls and predictions (#61): in memory, the next update after a restart brings them back.
  const polls = createPolls({ bus, onChange: (p) => broadcast("polls", p) });
  const offs = [
    session.close,
    polls.close,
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
    if (!LOOPBACK_NAMES.has(hostname(host))) return c.json(errorBody("forbidden_host"), 403);
    const origin = c.req.header("origin");
    if (origin !== undefined && origin !== `http://${host}` && !allowedOrigins.includes(origin))
      return c.json(errorBody("forbidden_origin"), 403);
    // Forces a CORS preflight (never answered) for any cross-site write.
    if (
      !["GET", "HEAD"].includes(c.req.method) &&
      !c.req.header("content-type")?.startsWith("application/json")
    )
      return c.json(errorBody("json_required"), 415);
    await next();
  });

  app.route(
    "/api/ws",
    wsRoutes({
      upgradeWebSocket,
      clients,
      sourceIds: () => sources.keys(),
      statusFrame,
      session,
      alerts,
      streamInfo,
      goals,
      polls,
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
        return c.json(errorBody("forbidden"), 403);
      // After the answer is flushed: stopping closes every connection, this one included.
      (c.env as HttpBindings).outgoing.once("finish", shutdown);
      return c.body(null, 202);
    });

  app.route("/api", sourceRoutes({ bus, sources, detect, broadcast, statusFrame }));
  app.route("/api", configRoutes({ bus, secrets, startup }));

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
        load: () => settings(db).get(WIDGETS_STORE_KEY),
        save: (all) => settings(db).set(WIDGETS_STORE_KEY, all),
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
  // Widgets hear about a skip (`event:skip`).
  const skip = () => {
    const play = alerts.state().current?.play;
    // Widgets first: alerts.skip() broadcasts the next alert and its holders, and skip() clears holders (#513).
    if (play !== undefined) widgetServer?.skip(play);
    alerts.skip();
  };
  app.route(
    "/api/alerts",
    alertRoutes({ ...alerts, skip }, async (c) => {
      if (db) await settings(db).set(ALERTS_KEY, c);
    }),
  );
  if (db)
    app.route(
      "/api/global-shortcuts",
      globalShortcutRoutes(db, {
        skipAlert: skip,
        toggleAlerts: () => (alerts.state().paused ? alerts.resume() : alerts.pause()),
        clipMarker: () => addMarker?.(),
      }),
    );
  app.route("/api/stream-info", streamInfoRoutes(streamInfo, bus));
  app.route("/api/goals", goalRoutes(goals));
  app.route("/api/polls", pollRoutes(polls, bus));
  if (db) app.route("/api/onboarding", onboardingRoutes(db));
  if (db) app.route("/api/captures", captureRoutes(db, { dir: capturesDir, onRecording }));
  if (golive) app.route("/api/golive", golive);
  if (obs) app.route("/api/obs", obs);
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
        closeClients(wss);
        server.close(() => void saving.then(resolve));
        (server as { closeAllConnections?: () => void }).closeAllConnections?.();
      });
    },
  };
}
