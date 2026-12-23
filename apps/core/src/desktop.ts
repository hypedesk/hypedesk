// SPDX-License-Identifier: AGPL-3.0-only
// Desktop mode for the packaged binary (#185): data in the per-user app-data folder and a clean
// stop on Ctrl+C, Shut down server or an update. Headless (#244): no console, so output goes to
// <dataDir>/logs; a second start hands off to the running core. The core never opens a window, the
// desktop app or a browser, however it is started (#291): the app and the browser are its clients.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import pkg from "../package.json" with { type: "json" };
import { updateRoutes } from "./api/update.ts";
import { corePort, dataDir, main } from "./index.ts";
import { createLogFile, logCrashes, teeConsole } from "./log.ts";
import { createUpdater } from "./update/index.ts";
import { UPDATE_PUBLIC_KEY } from "./update/public-key.ts";

/** What answers on the core's port: a running HypeDesk, another program, or nothing. */
export async function probeCore(port: number): Promise<"hypedesk" | "other" | "free"> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(2000),
    });
    const body = (await res.json().catch(() => null)) as { app?: unknown } | null;
    return body?.app === "hypedesk" ? "hypedesk" : "other";
  } catch {
    // Nothing answered HTTP. Something silent holding the port still fails main() with EADDRINUSE.
    return "free";
  }
}

/** Whether this process could listen on the port, checked before main() opens the database. */
const canBind = (port: number) =>
  new Promise<boolean>((resolve) => {
    const server = createServer()
      .once("error", () => resolve(false))
      .listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });

/** What tests replace; production uses the defaults. */
export interface DesktopDeps {
  dir?: string;
  port?: number;
  exit?: (code: number) => void;
  probe?: typeof probeCore;
  start?: typeof main;
  /** Pause between probes while another HypeDesk starts on the port. */
  retryMs?: number;
}

// Arguments are ignored: `--no-window` (old shortcuts, the app) is a no-op since #291.
export async function runDesktop({
  dir = dataDir(),
  port = corePort(),
  exit = process.exit,
  probe = probeCore,
  start = main,
  retryMs = 500,
}: DesktopDeps = {}) {
  teeConsole(createLogFile(join(dir, "logs")));
  logCrashes(exit);
  const url = `http://127.0.0.1:${port}/`;
  const fail = (message: string, error?: unknown) => {
    console.error(message, ...(error === undefined ? [] : [error]));
    exit(1);
  };
  const inUse = `Port ${port} is in use by another program. Close it or set HYPEDESK_PORT to a free port.`;
  // Who holds the port; when it doesn't answer yet, it may be a HypeDesk still starting (two
  // starts at once, or a busy core missing the probe), so ask again for a few seconds.
  const holder = async () => {
    for (let i = 0; i < 6; i++) {
      const found = await probe(port);
      if (found !== "free") return found;
      await new Promise((r) => setTimeout(r, retryMs));
    }
    return "other";
  };
  const handOff = (found: "hypedesk" | "other") => {
    if (found === "other") return fail(inUse);
    console.log(`HypeDesk is already running on ${url}.`);
    exit(0);
  };

  let found = await probe(port);
  if (found === "free" && !(await canBind(port))) found = await holder();
  if (found !== "free") return handOff(found);

  // The release zip puts the dashboard build next to the executable.
  const bundled = join(dirname(process.execPath), "dashboard");
  // Only the installed Windows build updates itself: the installer is Windows-only.
  const updater =
    process.platform === "win32"
      ? createUpdater({
          current: pkg.version,
          publicKey: UPDATE_PUBLIC_KEY,
          write: async (name, data) => {
            const file = join(await mkdtemp(join(tmpdir(), "hypedesk-update-")), name);
            await writeFile(file, data);
            return file;
          },
          // The setup log lands next to ours, so a failed update (e.g. no WebView2) is findable.
          // Spawn errors arrive async: resolve on "spawn", reject on "error" so the update shows
          // the error and the core stays up (#518).
          launch: (file, args) =>
            new Promise<void>((resolve, reject) => {
              spawn(file, [...args, `/LOG=${join(dir, "logs", "setup.log")}`], {
                detached: true,
                stdio: "ignore",
              })
                .once("error", reject)
                .once("spawn", resolve)
                .unref();
            }),
          stop: () => quit("update"),
          failedFile: join(dir, "update-failed.json"),
        })
      : undefined;
  let app: Awaited<ReturnType<typeof main>>;
  try {
    app = await start({
      dashboardDir: existsSync(join(bundled, "index.html")) ? bundled : undefined,
      officialWidgetsDir: join(dirname(process.execPath), "widgets"),
      port,
      update: updater && updateRoutes(updater),
      onShutdown: () => quit("shutdown requested"),
    });
  } catch (error) {
    // Two instances started at once: the loser finds the port taken here.
    const { code, port: busy } = error as { code?: string; port?: number };
    // The widget listener (#308) is busy, not the core's: another instance cannot be the cause
    // (#518).
    if (code === "EADDRINUSE" && busy !== undefined && busy !== port)
      return fail(
        `Port ${busy} is in use by another program. Close it or set HYPEDESK_WIDGET_PORT to a free port.`,
      );
    if (code === "EADDRINUSE") return handOff(await holder());
    return fail("HypeDesk could not start:", error);
  }
  console.log(`Data folder: ${dir}`);

  let stopping = false;
  const quit = (why: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`Stopping HypeDesk (${why})…`);
    void app.stop().then(
      () => exit(0),
      (e) => fail("Stopping failed:", e),
    );
  };
  // SIGHUP: the console window was closed (Windows gives a few seconds to clean up).
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.once(signal, () => quit(signal));
  // Now, and whenever the dashboard asks (#455): shown again from the tray, or Check for updates.
  updater?.start();

  console.log(`HypeDesk is running on ${url}. Open it in the HypeDesk app or a browser.`);
}
