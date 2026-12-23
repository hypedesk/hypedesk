// SPDX-License-Identifier: AGPL-3.0-only

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { startApi } from "../src/api/index.ts";
import { createBus } from "../src/bus/index.ts";
import * as desktop from "../src/desktop.ts";
import { probeCore, runDesktop } from "../src/desktop.ts";
import { corePort, dataDir } from "../src/index.ts";
import { SecretStore } from "../src/secrets/index.ts";

const winEnv = { APPDATA: "C:\\Users\\a\\AppData\\Roaming" };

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

describe("no UI from the core (#291)", () => {
  test("exports nothing that opens a window, the app or a browser", () => {
    expect(Object.keys(desktop).sort()).toEqual(["probeCore", "runDesktop"]);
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
  const run = (over: Parameters<typeof runDesktop>[0] = {}) => {
    const exit = vi.fn();
    const start = vi.fn(async () => {
      throw new Error("main() must not run");
    });
    const done = runDesktop({
      dir,
      port: 1,
      exit,
      start: start as never,
      retryMs: 0,
      ...over,
    });
    return { exit, start, done };
  };

  test("hands off to a running HypeDesk: logs its URL and exits 0, opening nothing", async () => {
    const r = run({ probe: async () => "hypedesk" });
    await r.done;
    expect(r.exit).toHaveBeenCalledWith(0);
    expect(r.start).not.toHaveBeenCalled();
    expect(log()).toContain("HypeDesk is already running on http://127.0.0.1:1/");
  });

  test("another program on the port: exit 1 with a clear error, the database untouched", async () => {
    const r = run({ probe: async () => "other" });
    await r.done;
    expect(r.exit).toHaveBeenCalledWith(1);
    expect(r.start).not.toHaveBeenCalled();
    expect(log()).toContain("ERROR Port 1 is in use by another program");
  });

  test("a start-up failure is logged and exits 1", async () => {
    const r = run({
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
    const r = run({
      probe,
      port: 0,
      start: (async () => {
        throw Object.assign(new Error("listen EADDRINUSE"), { code: "EADDRINUSE" });
      }) as never,
    });
    await r.done;
    expect(probe).toHaveBeenCalledTimes(3);
    expect(r.exit).toHaveBeenCalledWith(0);
  });

  test("a busy widget port names that port and HYPEDESK_WIDGET_PORT (#518)", async () => {
    const r = run({
      probe: async () => "free",
      port: 0,
      start: (async () => {
        throw Object.assign(new Error("listen EADDRINUSE"), { code: "EADDRINUSE", port: 4849 });
      }) as never,
    });
    await r.done;
    expect(r.exit).toHaveBeenCalledWith(1);
    expect(log()).toMatch(/Port 4849 is in use .* HYPEDESK_WIDGET_PORT/);
  });

  test("a port held by something silent is re-probed before giving up", async () => {
    const holder = createServer();
    await new Promise<void>((r) => holder.listen(0, "127.0.0.1", r));
    const { port } = holder.address() as AddressInfo;
    try {
      const probe = vi.fn(async () => "free" as const);
      const r = run({ probe, port });
      await r.done;
      expect(probe.mock.calls.length).toBeGreaterThan(1);
      expect(r.start).not.toHaveBeenCalled();
      expect(r.exit).toHaveBeenCalledWith(1);
    } finally {
      await new Promise((r) => holder.close(r));
    }
  });
});
