// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { createLogFile, teeConsole } from "../src/log.ts";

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
