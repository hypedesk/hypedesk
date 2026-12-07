// SPDX-License-Identifier: AGPL-3.0-only
// Desktop mode for the packaged binary (#185): data in the per-user app-data folder, the dashboard
// in an Edge app window, and a clean stop when that window closes or on Ctrl+C.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, win32 } from "node:path";
import { dataDir, main } from "./index.ts";

type Env = Record<string, string | undefined>;

/**
 * Edge's app mode with its own profile: own window and taskbar icon, and the spawned process lives
 * as long as the window, so `window: true` means its exit is the app closing. Otherwise the
 * default browser opens the URL and only Ctrl+C stops the core.
 */
export function appWindowCommand(
  url: string,
  profileDir: string,
  env: Env = process.env,
  platform = process.platform,
  exists: (path: string) => boolean = existsSync,
): { file: string; args: string[]; window: boolean } {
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

// An Edge that exits this fast handed the URL to a window already open on the same profile
// (e.g. after a crash), so it is not the user closing the app.
const HANDOFF_MS = 3000;

export async function runDesktop(argv = process.argv) {
  const dir = dataDir();
  // The release zip puts the dashboard build next to the executable.
  const bundled = join(dirname(process.execPath), "dashboard");
  let app: Awaited<ReturnType<typeof main>>;
  try {
    app = await main({
      dashboardDir: existsSync(join(bundled, "index.html")) ? bundled : undefined,
    });
  } catch (error) {
    console.error("HypeDesk could not start:", error);
    // Keep a double-clicked console window open long enough to read the error.
    setTimeout(() => process.exit(1), 15_000);
    return;
  }
  console.log(`Data folder: ${dir}`);

  let stopping = false;
  const quit = (why: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`Stopping HypeDesk (${why})…`);
    void app
      .stop()
      .catch((e) => console.error("Stopping failed:", e))
      .finally(() => process.exit(0));
  };
  // SIGHUP: the console window was closed (Windows gives a few seconds to clean up).
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.once(signal, () => quit(signal));

  if (argv.includes("--no-window")) return;
  const url = `http://127.0.0.1:${app.api.port}/`;
  const { file, args, window } = appWindowCommand(url, join(dir, "edge-profile"));
  const started = Date.now();
  const child = spawn(file, args, { stdio: "ignore", windowsHide: !window });
  child.on("error", (e) =>
    console.error(`Could not open ${url} (${e.message}); open it in a browser.`),
  );
  if (!window) return console.log(`Opened ${url} in the default browser. Press Ctrl+C to stop.`);
  console.log("Close the HypeDesk window or press Ctrl+C to stop.");
  child.on("exit", () => {
    if (Date.now() - started > HANDOFF_MS) quit("window closed");
    else console.log(`HypeDesk is open in an existing window (${url}). Press Ctrl+C to stop.`);
  });
}
