// SPDX-License-Identifier: AGPL-3.0-only

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { startApi } from "../src/api/index.ts";
import { createBus } from "../src/bus/index.ts";
import { appWindowCommand, probeCore, runDesktop, spawnOptions } from "../src/desktop.ts";
import { corePort, dataDir } from "../src/index.ts";
import { SecretStore } from "../src/secrets/index.ts";

const URL_ = "http://127.0.0.1:4848/";
const winEnv = {
  APPDATA: "C:\\Users\\a\\AppData\\Roaming",
  "ProgramFiles(x86)": "C:\\Program Files (x86)",
  ProgramFiles: "C:\\Program Files",
  LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local",
};

describe("dataDir", () => {
  test("is %APPDATA%\\HypeDesk on Windows", () => {
    expect(dataDir(winEnv, "win32")).toBe("C:\\Users\\a\\AppData\\Roaming\\HypeDesk");
  });
  test("is ~/.hypedesk elsewhere", () => {
    expect(dataDir({}, "darwin")).toBe(join(homedir(), ".hypedesk"));
  });
});

describe("corePort", () => {
  test("defaults to 4848 when HYPEDESK_PORT is unset or empty", () => {
    expect(corePort({})).toBe(4848);
    expect(corePort({ HYPEDESK_PORT: "" })).toBe(4848);
    expect(corePort({ HYPEDESK_PORT: "5000" })).toBe(5000);
  });
});

describe("appWindowCommand", () => {
  const profile = "C:\\Users\\a\\AppData\\Roaming\\HypeDesk\\edge-profile";

  test("opens Edge in app mode with its own profile", () => {
    const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    const cmd = appWindowCommand(URL_, profile, winEnv, "win32", (p) => p === edge);
    expect(cmd).toEqual({
      file: edge,
      args: [
        `--app=${URL_}`,
        `--user-data-dir=${profile}`,
        "--no-first-run",
        "--no-default-browser-check",
      ],
      window: true,
    });
  });

  test("opens the desktop app instead when it is installed next to the core (#246)", () => {
    const dir = "C:\\Users\\a\\AppData\\Local\\Programs\\HypeDesk";
    const app = `${dir}\\HypeDesk.exe`;
    expect(appWindowCommand(URL_, profile, winEnv, "win32", () => true, dir)).toEqual({
      file: app,
      args: [],
      window: false,
    });
    expect(
      appWindowCommand(URL_, profile, {}, "linux", (p) => p === "/opt/hd/HypeDesk", "/opt/hd"),
    ).toEqual({ file: "/opt/hd/HypeDesk", args: [], window: false });
  });

  test("finds a per-user Edge install", () => {
    const edge = "C:\\Users\\a\\AppData\\Local\\Microsoft\\Edge\\Application\\msedge.exe";
    expect(appWindowCommand(URL_, profile, winEnv, "win32", (p) => p === edge).file).toBe(edge);
  });

  test("falls back to the default browser without Edge", () => {
    expect(appWindowCommand(URL_, profile, winEnv, "win32", () => false)).toEqual({
      file: "cmd",
      args: ["/c", "start", "", URL_],
      window: false,
    });
  });

  test("uses the default browser on macOS and Linux", () => {
    expect(appWindowCommand(URL_, profile, {}, "darwin", () => true).file).toBe("open");
    expect(appWindowCommand(URL_, profile, {}, "linux", () => true).file).toBe("xdg-open");
  });
});

describe("spawnOptions", () => {
  test("detaches the desktop app so it outlives the core, and does not hide it", () => {
    expect(spawnOptions({ file: "C:\\HypeDesk\\HypeDesk.exe", window: false })).toEqual({
      stdio: "ignore",
      windowsHide: false,
      detached: true,
    });
  });
  test("keeps Edge attached (its exit is the window closing) and hides cmd's console", () => {
    expect(spawnOptions({ file: "msedge.exe", window: true }).detached).toBe(false);
    expect(spawnOptions({ file: "cmd", window: false }).windowsHide).toBe(true);
  });
});

describe("probeCore (single instance)", () => {
  test("finds a running HypeDesk", async () => {
    const none = async () => null;
    const store = new SecretStore({ get: none, set: async () => {}, delete: async () => false });
    const api = await startApi({ bus: createBus(), secrets: store, port: 0 });
    try {
      expect(await probeCore(api.port)).toBe("hypedesk");
    } finally {
      await api.close();
    }
  });

  test("tells another program on the port from a free port", async () => {
    const other = createServer((_req, res) => res.end('{"app":"something"}'));
    await new Promise<void>((r) => other.listen(0, "127.0.0.1", r));
    const { port } = other.address() as AddressInfo;
    try {
      expect(await probeCore(port)).toBe("other");
    } finally {
      await new Promise((r) => other.close(r));
    }
    expect(await probeCore(port)).toBe("free");
  });
});

describe("runDesktop start-up", () => {
  const CRASH = ["uncaughtException", "unhandledRejection"] as const;
  let dir: string;
  let restore: () => void;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hypedesk-desktop-"));
    const original = { ...console };
    const listeners = CRASH.map((e) => process.listeners(e));
    for (const level of ["log", "info", "warn", "error", "debug"] as const)
      console[level] = () => {};
    restore = () => {
      Object.assign(console, original);
      CRASH.forEach((e, i) => {
        for (const l of process.listeners(e)) if (!listeners[i]?.includes(l)) process.off(e, l);
      });
      rmSync(dir, { recursive: true, force: true });
    };
  });
  afterEach(() => restore());

  const log = () => readFileSync(join(dir, "logs", "hypedesk-core.log"), "utf8");
  const run = (argv: string[], over: Parameters<typeof runDesktop>[1] = {}) => {
    const exit = vi.fn();
    const open = vi.fn(() => ({ child: { unref: () => {} }, window: true }));
    const start = vi.fn(async () => {
      throw new Error("main() must not run");
    });
    const done = runDesktop(argv, {
      dir,
      port: 1,
      exit,
      open: open as never,
      start: start as never,
      retryMs: 0,
      ...over,
    });
    return { exit, open, start, done };
  };

  test("hands off to a running HypeDesk: opens its window and exits 0", async () => {
    const r = run([], { probe: async () => "hypedesk" });
    await r.done;
    expect(r.exit).toHaveBeenCalledWith(0);
    expect(r.open).toHaveBeenCalledWith("http://127.0.0.1:1/", dir);
    expect(r.start).not.toHaveBeenCalled();
    expect(log()).toContain("HypeDesk is already running on http://127.0.0.1:1/");
  });

  test("with --no-window the hand-off opens nothing", async () => {
    const r = run(["--no-window"], { probe: async () => "hypedesk" });
    await r.done;
    expect(r.exit).toHaveBeenCalledWith(0);
    expect(r.open).not.toHaveBeenCalled();
  });

  test("another program on the port: exit 1 with a clear error, the database untouched", async () => {
    const r = run([], { probe: async () => "other" });
    await r.done;
    expect(r.exit).toHaveBeenCalledWith(1);
    expect(r.start).not.toHaveBeenCalled();
    expect(log()).toContain("ERROR Port 1 is in use by another program");
  });

  test("a start-up failure is logged and exits 1", async () => {
    const r = run([], {
      probe: async () => "free",
      port: 0,
      start: (async () => {
        throw new Error("database is corrupt");
      }) as never,
    });
    await r.done;
    expect(r.exit).toHaveBeenCalledWith(1);
    expect(log()).toMatch(/ERROR HypeDesk could not start: Error: database is corrupt/);
  });

  test("losing the race for the port (EADDRINUSE) hands off to the winner", async () => {
    const answers = ["free", "free", "hypedesk"] as const;
    let i = 0;
    const probe = vi.fn(async () => answers[Math.min(i++, answers.length - 1)] ?? "hypedesk");
    const r = run([], {
      probe,
      port: 0,
      start: (async () => {
        throw Object.assign(new Error("listen EADDRINUSE"), { code: "EADDRINUSE" });
      }) as never,
    });
    await r.done;
    expect(probe).toHaveBeenCalledTimes(3);
    expect(r.exit).toHaveBeenCalledWith(0);
    expect(r.open).toHaveBeenCalled();
  });

  test("a port held by something silent is re-probed before giving up", async () => {
    const holder = createServer();
    await new Promise<void>((r) => holder.listen(0, "127.0.0.1", r));
    const { port } = holder.address() as AddressInfo;
    try {
      const probe = vi.fn(async () => "free" as const);
      const r = run([], { probe, port });
      await r.done;
      expect(probe.mock.calls.length).toBeGreaterThan(1);
      expect(r.start).not.toHaveBeenCalled();
      expect(r.exit).toHaveBeenCalledWith(1);
    } finally {
      await new Promise((r) => holder.close(r));
    }
  });
});
