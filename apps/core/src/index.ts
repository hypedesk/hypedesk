// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, win32 } from "node:path";
import type { Hono } from "hono";
import { startApi } from "./api/index.ts";
import { obsRoutes } from "./api/obs.ts";
import { createBus } from "./bus/index.ts";
import { openDb, settings } from "./db/index.ts";
import { CAPTURE_KEY, RECORD_KEY } from "./db/keys.ts";
import { createGoLive } from "./golive/index.ts";
import { obsUrl } from "./golive/targets/index.ts";
import { createObsControl } from "./obs/index.ts";
import { SecretStore } from "./secrets/index.ts";
import { createCapture } from "./sources/capture.ts";
import { logDetection } from "./sources/detect/index.ts";
import { createSourceStartup, type SourceFactories } from "./sources/startup.ts";
import { DEFAULT_WIDGET_PORT } from "./widgets/server.ts";

/** Per-user data folder (#185): `%APPDATA%\HypeDesk` on Windows, `~/.hypedesk` elsewhere. */
export const dataDir = (
  env: Record<string, string | undefined> = process.env,
  platform = process.platform,
) =>
  platform === "win32" && env.APPDATA
    ? win32.join(env.APPDATA, "HypeDesk")
    : join(homedir(), ".hypedesk");

// Empty counts as unset: Number("") would be port 0, a random port no client can find. The desktop
// app (apps/desktop) parses it the same way.
export const corePort = (env: Record<string, string | undefined> = process.env) =>
  Number(env.HYPEDESK_PORT || 4848);

/** The widget origin (#308): `HYPEDESK_WIDGET_PORT`, default 4849. */
export const widgetPort = (env: Record<string, string | undefined> = process.env) =>
  Number(env.HYPEDESK_WIDGET_PORT || DEFAULT_WIDGET_PORT);

export interface MainOptions {
  port?: number;
  /** Defaults to `apps/dashboard/dist`; the packaged binary passes its own copy. */
  dashboardDir?: string;
  /** Overlay widget origin (#308). */
  widgetPort?: number;
  /** Official widgets; defaults to the repo's `widgets/`, the packaged binary passes its copy. */
  officialWidgetsDir?: string;
  /** Raw captures go to `captures/` next to it. */
  dbPath?: string;
  /** Defaults to the OS keychain. */
  secrets?: SecretStore;
  /** Defaults to SOURCE_FACTORIES; tests point sources at fake sockets. */
  factories?: SourceFactories;
  /** In-app updater routes (#227); only the packaged Windows build passes them. */
  update?: Hono;
  /** `POST /api/shutdown` (#244): stops the core and ends the process. Not served without it. */
  onShutdown?: () => void;
}

/** Production defaults; tests (E2E harness, smoke test) replace what they need (#211). */
export async function main({
  port = corePort(),
  widgetPort: widgetsPort = widgetPort(),
  officialWidgetsDir,
  dashboardDir,
  dbPath = process.env.HYPEDESK_DB ?? join(dataDir(), "hypedesk.db"),
  secrets = new SecretStore(),
  factories,
  update,
  onShutdown,
}: MainOptions = {}) {
  for (const p of [port, widgetsPort])
    if (!Number.isInteger(p) || p < 0 || p > 65535) throw new RangeError(`Invalid port: ${p}`);
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = await openDb(dbPath);
  const bus = createBus();
  const capturesDir = join(dirname(dbPath), "captures");
  const capture = createCapture({
    dir: capturesDir,
    enabled: async () => (await settings(db).get(CAPTURE_KEY)) !== false,
    recording: (await settings(db).get(RECORD_KEY)) === true,
  });
  const sources = createSourceStartup({
    bus,
    secrets,
    settings: settings(db),
    capture,
    factories,
  });
  // OBS as a connection (#62): kept open with backoff; a new URL or password reconnects it.
  const obs = createObsControl({ url: () => obsUrl(settings(db)), secrets });
  // TikTok's category and title are the ones our Go Live module started with (#311).
  let api: Awaited<ReturnType<typeof startApi>> | undefined;
  const golive = await createGoLive({
    settings: settings(db),
    secrets,
    onLive: ({ title, category }) =>
      api?.streamInfo.update({
        platform: "tiktok",
        title,
        ...(category.name ? { category: category.name } : {}),
        updatedAt: Date.now(),
      }),
    onObsUrl: () => void obs.reconnect(),
  });
  api = await startApi({
    bus,
    secrets,
    port,
    db,
    dashboardDir,
    startup: {
      ...sources,
      secretChanged: async (name) => {
        await sources.secretChanged(name);
        if (name === "obs.password") await obs.reconnect();
      },
    },
    capturesDir,
    // An in-memory database (tests) has no data folder to install widgets into.
    widgets:
      dbPath === ":memory:"
        ? undefined
        : {
            dir: join(dirname(dbPath), "widgets"),
            mediaDir: join(dirname(dbPath), "media"),
            officialDir: officialWidgetsDir,
            port: widgetsPort,
          },
    // YouTube subscribes to every event only while recording: reconnect it to apply the switch.
    onRecording: async (on) => {
      capture.setRecording(on);
      await sources.reconnect("youtube:streamerbot");
    },
    golive: golive.routes,
    obs: obsRoutes(obs),
    addMarker: () => obs.addMarker(),
    update,
    shutdown: onShutdown,
  });
  console.log(`HypeDesk core on http://${api.address}:${api.port}`);
  if (api.widgetPort) console.log(`Overlay widgets on http://${api.address}:${api.widgetPort}`);
  void logDetection();
  void obs.connect();
  void sources.start(api.addSource).catch((e) => console.error("Starting sources failed:", e));
  const stop = async () => {
    await golive.flow.close();
    await obs.disconnect();
    await sources.stop();
    await api.close();
    await db.destroy();
  };
  return { bus, api, db, stop };
}

// Entry point only when run directly, not when imported (tests, MCP, the packaged app in
// desktop.ts). `import.meta.main` stays false for bundled modules, unlike comparing argv[1].
if (import.meta.main) {
  let stopping = false;
  const quit = () => {
    if (stopping) return;
    stopping = true;
    stop().then(
      () => process.exit(0),
      (e) => {
        console.error("Stopping failed:", e);
        process.exit(1);
      },
    );
  };
  const { stop } = await main({ onShutdown: quit });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, quit);
}
