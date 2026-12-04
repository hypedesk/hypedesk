// SPDX-License-Identifier: AGPL-3.0-only
// UNOFFICIAL: "Load from PC" reads the Streamlabs API token that a logged-in Streamlabs Desktop keeps
// in its Electron localStorage, key `PersistentStatefulService-UserService`, JSON `auth.apiToken`.
// Behaviour studied (no code copied) from Streamlabs Desktop (GPL-3.0):
//   https://github.com/streamlabs/desktop/blob/master/app/services/core/persistent-stateful-service.ts
//   https://github.com/streamlabs/desktop/blob/master/app/services/user/index.ts
// Chromium localStorage in LevelDB: key `_<origin>\0` + string, value = string; each string is
// prefixed 0x00 (UTF-16LE) or 0x01 (Latin-1). See
//   https://source.chromium.org/chromium/chromium/src/+/main:components/services/storage/dom_storage/local_storage_impl.cc
// Spike #11 (docs/spikes.md). Never log the token.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SecretStore } from "../../secrets/index.ts";
import { readLevelDb } from "./leveldb.ts";

const STORAGE_KEY = "PersistentStatefulService-UserService";

function defaultAppData() {
  if (process.platform === "win32")
    return process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support");
  return process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
}

export const streamlabsLevelDbDir = (appData = defaultAppData()) =>
  join(appData, "slobs-client", "Local Storage", "leveldb");

const chromiumString = (b: Buffer) =>
  b[0] === 0 ? b.subarray(1).toString("utf16le") : b.subarray(1).toString("latin1");

/** The current `auth.apiToken` stored in that LevelDB folder, if any. */
export function findStreamlabsToken(dir: string): string | undefined {
  if (!existsSync(dir)) return undefined;
  for (const [key, value] of readLevelDb(dir)) {
    const sep = key.indexOf("\0");
    if (!key.startsWith("_") || sep < 0) continue;
    if (chromiumString(Buffer.from(key.slice(sep + 1), "latin1")) !== STORAGE_KEY) continue;
    try {
      const token = JSON.parse(chromiumString(value))?.auth?.apiToken;
      if (typeof token === "string" && token) return token;
    } catch {
      // Not JSON: keep looking (another origin may hold it).
    }
  }
  return undefined;
}

/** Reads the token from Streamlabs Desktop and stores it in the keychain. Never returns the token. */
export async function loadStreamlabsTokenFromPc({
  secrets,
  appData,
}: {
  secrets: Pick<SecretStore, "set">;
  appData?: string;
}): Promise<{ found: boolean; dir: string }> {
  const dir = streamlabsLevelDbDir(appData);
  const token = findStreamlabsToken(dir);
  if (token) await secrets.set("streamlabs.token", token);
  return { found: Boolean(token), dir };
}
