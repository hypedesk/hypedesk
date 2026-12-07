// SPDX-License-Identifier: AGPL-3.0-only
// The LevelDB folders in fixtures/leveldb were written by a real LevelDB (classic-level, Snappy on):
// a Chromium-style localStorage with fake tokens. `ldb-only` has the token only in a compacted,
// Snappy-compressed .ldb table; `ldb-and-log` adds a newer UTF-16 value in the .log.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { readLevelDb, snappyDecompress } from "../../../src/golive/streamlabs/leveldb.ts";
import {
  findStreamlabsToken,
  loadStreamlabsTokenFromPc,
} from "../../../src/golive/streamlabs/token-pc.ts";

const dir = (name: string) => fileURLToPath(new URL(`./fixtures/leveldb/${name}`, import.meta.url));

describe("LevelDB reader", () => {
  test("decodes Snappy literals and overlapping copies", () => {
    // len 10; literal "ab"; copy (1-byte offset form) len 8 offset 2
    expect(snappyDecompress(Buffer.from([10, 0x04, 0x61, 0x62, 0x11, 0x02])).toString()).toBe(
      "ababababab",
    );
  });

  test("reads keys from a compressed .ldb table", () => {
    const keys = [...readLevelDb(dir("ldb-only")).keys()];
    expect(keys).toContain("META:file://");
    expect(keys).toContain("_file://\0\x01PersistentStatefulService-UserService");
  });

  test("a deletion in the .log hides the older table value", () => {
    expect(readLevelDb(dir("ldb-and-log")).has("_file://\0\x01other")).toBe(false);
  });
});

describe("Load from PC", () => {
  const appDirs: string[] = [];
  afterEach(() => {
    for (const d of appDirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  test("finds the token inside a Snappy .ldb table", () => {
    expect(findStreamlabsToken(dir("ldb-only"))).toBe("FAKE-old-token-in-ldb-0001");
  });

  test("the newer .log value wins (UTF-16 value)", () => {
    expect(findStreamlabsToken(dir("ldb-and-log"))).toBe("FAKE-new-token-in-log-0002");
  });

  test("stores the token in the keychain and never returns it", async () => {
    const appData = mkdtempSync(join(tmpdir(), "hd-sl-"));
    appDirs.push(appData);
    cpSync(dir("ldb-and-log"), join(appData, "slobs-client", "Local Storage", "leveldb"), {
      recursive: true,
    });
    const stored = new Map<string, string>();
    const result = await loadStreamlabsTokenFromPc({
      secrets: { set: async (n, v) => void stored.set(n, v) },
      appData,
    });
    expect(result.found).toBe(true);
    expect(JSON.stringify(result)).not.toContain("FAKE-new-token");
    expect(stored.get("streamlabs.token")).toBe("FAKE-new-token-in-log-0002");
  });

  test("reports not found when Streamlabs Desktop is not installed", async () => {
    const stored = new Map<string, string>();
    const result = await loadStreamlabsTokenFromPc({
      secrets: { set: async (n, v) => void stored.set(n, v) },
      appData: join(tmpdir(), "hd-no-such-dir"),
    });
    expect(result.found).toBe(false);
    expect(stored.size).toBe(0);
  });
});
