// SPDX-License-Identifier: AGPL-3.0-only
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { startApi } from "../src/api/index.ts";
import { createBus } from "../src/bus/index.ts";
import { appWindowCommand, probeCore } from "../src/desktop.ts";
import { dataDir } from "../src/index.ts";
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
