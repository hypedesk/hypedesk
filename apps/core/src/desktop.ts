// SPDX-License-Identifier: AGPL-3.0-only
// Desktop mode for the packaged binary (#185): data in the per-user app-data folder, the dashboard
// in an Edge app window, and a clean stop when that window closes or on Ctrl+C. Headless (#244): no
// console, so output goes to <dataDir>/logs; a second start hands off to the running core.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, posix, win32 } from "node:path";
import pkg from "../package.json" with { type: "json" };
import { corePort, dataDir, main } from "./index.ts";
import { createLogFile, logCrashes, teeConsole } from "./log.ts";
import { createUpdater } from "./update/index.ts";
import { UPDATE_PUBLIC_KEY } from "./update/public-key.ts";

type Env = Record<string, string | undefined>;

/**
 * The desktop app (#246) when it is installed next to the core in `appDir`: it owns the window and
 * attaches to this core, and closing it leaves the core running. Without it, Edge's app mode with
 * its own profile: own window and taskbar icon, and the spawned process lives as long as the
 * window, so `window: true` means its exit is the app closing. Otherwise the default browser opens
 * the URL and only Ctrl+C stops the core.
 */
export function appWindowCommand(
  url: string,
  profileDir: string,
  env: Env = process.env,
  platform = process.platform,
  exists: (path: string) => boolean = existsSync,
  appDir?: string,
): { file: string; args: string[]; window: boolean } {
  if (appDir) {
    const app = (platform === "win32" ? win32 : posix).join(
      appDir,
      platform === "win32" ? "HypeDesk.exe" : "HypeDesk",
    );
    if (exists(app)) return { file: app, args: [], window: false };
  }
  if (platform === "darwin") return { file: "open", args: [url], window: false };
  if (platform !== "win32") return { file: "xdg-open", args: [url], window: false };
  const edge = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA]
    .filter((dir) => dir !== undefined)
    .map((dir) => win32.join(dir, "Microsoft", "Edge", "Application", "msedge.exe"))
    .find(exists);
  if (!edge) return { file: "cmd", args: ["/c", "start", "", url], window: false };
  const args = [
    `--app=${url}`,
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
  ];
  return { file: edge, args, window: true };
}

/**
 * Hide only the console of `cmd /c start`: a hidden start would also hide the desktop app.
 * Anything that is not our window (the desktop app, a browser opener) is detached: on Windows,
 * libuv puts other children in a kill-on-close job, so the app would die with the core (a hand-off
 * exit, Shut down server, an update) instead of staying in the tray. Edge stays attached: its exit
 * is the window closing.
 */
export const spawnOptions = (cmd: { file: string; window: boolean }) => ({
  stdio: "ignore" as const,
  windowsHide: cmd.file === "cmd",
  detached: !cmd.window,
});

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

const openWindow = (url: string, dir: string) => {
  const cmd = appWindowCommand(
    url,
    join(dir, "edge-profile"),
    process.env,
    process.platform,
    existsSync,
    dirname(process.execPath),
  );
  const child = spawn(cmd.file, cmd.args, spawnOptions(cmd));
  child.on("error", (e) =>
    console.error(`Could not open ${url} (${e.message}); open it in a browser.`),
  );
  return { child, window: cmd.window };
};

// An Edge that exits this fast handed the URL to a window already open on the same profile
// (e.g. after a crash), so it is not the user closing the app.
const HANDOFF_MS = 3000;
const UPDATE_CHECK_MS = 6 * 60 * 60 * 1000;

/** What tests replace; production uses the defaults. */
export interface DesktopDeps {
  dir?: string;
  port?: number;
  exit?: (code: number) => void;
  probe?: typeof probeCore;
  start?: typeof main;
  open?: typeof openWindow;
  /** Pause between probes while another HypeDesk starts on the port. */
  retryMs?: number;
}

export async function runDesktop(
  argv = process.argv,
  {
    dir = dataDir(),
    port = corePort(),
    exit = process.exit,
    probe = probeCore,
    start = main,
    open = openWindow,
    retryMs = 500,
  }: DesktopDeps = {},
) {
  teeConsole(createLogFile(join(dir, "logs")));
  logCrashes(exit);
  const url = `http://127.0.0.1:${port}/`;
  const noWindow = argv.includes("--no-window");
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
    // Detached: this process exits now; the window stays (Edge hands it to its open profile).
    if (!noWindow) open(url, dir).child.unref();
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
          launch: (file, args) =>
            spawn(file, args, { detached: true, stdio: "ignore" })
              .on("error", (e) => console.error("Could not start the installer:", e))
              .unref(),
          stop: () => quit("update"),
        })
      : undefined;
  let app: Awaited<ReturnType<typeof main>>;
  try {
    app = await start({
      dashboardDir: existsSync(join(bundled, "index.html")) ? bundled : undefined,
      port,
      update: updater?.routes,
      onShutdown: () => quit("shutdown requested"),
    });
  } catch (error) {
    // Two instances started at once: the loser finds the port taken here.
    if ((error as { code?: string }).code === "EADDRINUSE") return handOff(await holder());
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
  if (updater) {
    void updater.check();
    setInterval(() => void updater.check(), UPDATE_CHECK_MS).unref();
  }

  if (noWindow) return;
  const started = Date.now();
  const { child, window } = open(url, dir);
  if (!window) return console.log(`Opened ${url} outside the core (desktop app or browser).`);
  console.log("Close the HypeDesk window or press Ctrl+C to stop.");
  child.on("exit", () => {
    if (Date.now() - started > HANDOFF_MS) quit("window closed");
    else console.log(`HypeDesk is open in an existing window (${url}). Press Ctrl+C to stop.`);
  });
}
