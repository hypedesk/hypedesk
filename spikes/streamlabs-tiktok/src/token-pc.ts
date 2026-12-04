// SPDX-License-Identifier: AGPL-3.0-only
// UNOFFICIAL: "Load from PC" — read the Streamlabs API token that a logged-in Streamlabs Desktop keeps on disk.
// Streamlabs Desktop persists UserService state in Electron localStorage under the key
// `PersistentStatefulService-UserService`, as JSON with `auth.apiToken` (source studied, no code copied:
// https://github.com/streamlabs/desktop/blob/master/app/services/core/persistent-stateful-service.ts,
// https://github.com/streamlabs/desktop/blob/master/app/services/user/index.ts).
// localStorage lives in a LevelDB folder. This scans its raw files instead of parsing LevelDB: values in the
// write-ahead .log are plain; values inside compacted .ldb tables may be Snappy-compressed and then not found.
//
// Usage (run it yourself): bun src/token-pc.ts [--save]
//   prints only the masked token; --save writes STREAMLABS_TOKEN to this spike's .env (gitignored).
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mask } from "./streamlabs";

const KEY = "PersistentStatefulService-UserService";
const TOKEN = /"apiToken"\s*:\s*"([^"\\]{16,})"/g;

/** All apiToken values that follow the UserService key, in file order. Tries Latin-1 and UTF-16LE text. */
export function findApiTokens(raw: Uint8Array): string[] {
  const found: string[] = [];
  for (const encoding of ["latin1", "utf16le"] as const) {
    const text = Buffer.from(raw).toString(encoding);
    let at = text.indexOf(KEY);
    while (at >= 0) {
      const window = text.slice(at, at + 64 * 1024);
      const next = window.indexOf(KEY, KEY.length);
      const scope = next > 0 ? window.slice(0, next) : window;
      for (const m of scope.matchAll(TOKEN)) found.push(m[1]!);
      at = text.indexOf(KEY, at + KEY.length);
    }
  }
  return found;
}

export function leveldbDir() {
  const base =
    process.platform === "win32"
      ? join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "slobs-client")
      : process.platform === "darwin"
        ? join(homedir(), "Library", "Application Support", "slobs-client")
        : join(homedir(), ".config", "slobs-client");
  return join(base, "Local Storage", "leveldb");
}

/** The most recent token: the newest file wins, and within a file the last record. */
export function loadTokenFromPc(dir = leveldbDir()): { token: string; file: string } | undefined {
  if (!existsSync(dir)) return undefined;
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".log") || f.endsWith(".ldb"))
    .map((f) => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const { f } of files) {
    const tokens = findApiTokens(readFileSync(join(dir, f)));
    if (tokens.length) return { token: tokens.at(-1)!, file: f };
  }
  return undefined;
}

if (import.meta.main) {
  const dir = leveldbDir();
  const hit = loadTokenFromPc(dir);
  if (!hit) {
    console.log(`No Streamlabs token found in ${dir}.`);
    console.log("Open Streamlabs Desktop logged in with TikTok, close it (it flushes localStorage on exit) and retry.");
    process.exit(1);
  }
  console.log(`Found a Streamlabs token in ${hit.file}: ${mask(hit.token)}`);
  if (process.argv.includes("--save")) {
    const envPath = fileURLToPath(new URL("../.env", import.meta.url));
    const lines = existsSync(envPath) ? readFileSync(envPath, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("STREAMLABS_TOKEN=")) : [];
    writeFileSync(envPath, [...lines, `STREAMLABS_TOKEN=${hit.token}`, ""].join("\n"));
    console.log(`Saved STREAMLABS_TOKEN to ${envPath} (gitignored).`);
  }
}
