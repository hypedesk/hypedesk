// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { createLogFile, logCrashes, maskInLogs, teeConsole } from "../src/log.ts";
import { SecretStore } from "../src/secrets/index.ts";

const dirs: string[] = [];
const tmp = () => {
  const dir = mkdtempSync(join(tmpdir(), "hypedesk-log-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

test("appends timestamped lines to hypedesk-core.log", () => {
  const dir = tmp();
  const write = createLogFile(dir);
  write("info", "hello");
  write("error", "boom");
  const text = readFileSync(join(dir, "hypedesk-core.log"), "utf8");
  expect(text).toMatch(/^\d{4}-\d\d-\d\dT[^ ]+ INFO hello\n.+ ERROR boom\n$/);
});

test("rotates by size and keeps only the last few files", () => {
  const dir = tmp();
  const write = createLogFile(dir, { maxBytes: 100, keep: 2 });
  for (let i = 0; i < 20; i++) write("info", `line ${i} ${"x".repeat(40)}`);
  expect(readdirSync(dir).sort()).toEqual([
    "hypedesk-core.log",
    "hypedesk-core.log.1",
    "hypedesk-core.log.2",
  ]);
  for (const f of readdirSync(dir))
    expect(readFileSync(join(dir, f), "utf8").length).toBeLessThanOrEqual(200);
  expect(readFileSync(join(dir, "hypedesk-core.log"), "utf8")).toContain("line 19");
});

test("teeConsole copies console output to the log, errors included", () => {
  const dir = tmp();
  const original = { ...console };
  const printed: unknown[][] = [];
  console.log = (...a: unknown[]) => void printed.push(a);
  console.error = (...a: unknown[]) => void printed.push(a);
  try {
    teeConsole(createLogFile(dir));
    console.log("port %d", 4848);
    console.error("failed:", new Error("nope"));
  } finally {
    Object.assign(console, original);
  }
  expect(printed).toHaveLength(2);
  const text = readFileSync(join(dir, "hypedesk-core.log"), "utf8");
  expect(text).toContain("INFO port 4848");
  expect(text).toContain("ERROR failed: Error: nope");
});

test("a failed rotation (file locked) still appends", () => {
  const dir = tmp();
  // A non-empty folder where the rotated file goes makes renameSync fail, like EBUSY on Windows.
  mkdirSync(join(dir, "hypedesk-core.log.1"));
  writeFileSync(join(dir, "hypedesk-core.log.1", "x"), "");
  const write = createLogFile(dir, { maxBytes: 50, keep: 1 });
  for (let i = 0; i < 5; i++) write("info", `line ${i} ${"x".repeat(40)}`);
  expect(readFileSync(join(dir, "hypedesk-core.log"), "utf8")).toContain("line 4");
});

test("masks stream keys, tokens, passwords and every value the SecretStore handled", async () => {
  const dir = tmp();
  const write = createLogFile(dir);
  const store = new SecretStore({
    get: async () => "hunter2-from-keychain",
    set: async () => {},
    delete: async () => true,
  });
  await store.get("obs.password");
  await store.set("streamlabs.token", "sl-token-set-through-api");
  maskInLogs("ab"); // too short to mask without noise
  write("error", "connect rtmps://live.example.com:443/app/live_123456789_SECRETKEY failed");
  write("error", "GET https://api.example.com/x?token=abcd1234efgh&x=1 password=pa55word");
  write("error", 'body {"stream_key":"sk_abcdefgh"} Authorization: Bearer eyJhbGciOi.payload');
  write("error", "auth failed with hunter2-from-keychain and sl-token-set-through-api; ab");
  const text = readFileSync(join(dir, "hypedesk-core.log"), "utf8");
  for (const secret of [
    "live_123456789_SECRETKEY",
    "abcd1234efgh",
    "pa55word",
    "sk_abcdefgh",
    "eyJhbGciOi.payload",
    "hunter2-from-keychain",
    "sl-token-set-through-api",
  ])
    expect(text).not.toContain(secret);
  expect(text).toContain("rtmps://live.example.com:443/app/live…(24 chars) failed");
  expect(text).toContain("token=abcd…(12 chars)&x=1");
  expect(text).toContain("hunt…(21 chars)");
  expect(text).toMatch(/; ab\n/);
});

test("a crash after logCrashes() is logged and exits 1", () => {
  const dir = tmp();
  const original = { ...console };
  const exit = vi.fn();
  console.error = () => {};
  teeConsole(createLogFile(dir));
  const off = logCrashes(exit);
  try {
    process.emit("uncaughtException", new Error("kaboom"));
    process.emit("unhandledRejection", new Error("async kaboom"), Promise.resolve());
  } finally {
    off();
    Object.assign(console, original);
  }
  expect(exit.mock.calls).toEqual([[1], [1]]);
  const text = readFileSync(join(dir, "hypedesk-core.log"), "utf8");
  expect(text).toContain("ERROR HypeDesk crashed: Error: kaboom");
  expect(text).toContain("ERROR HypeDesk crashed: Error: async kaboom");
});
