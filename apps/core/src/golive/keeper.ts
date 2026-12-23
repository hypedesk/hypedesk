// SPDX-License-Identifier: AGPL-3.0-only
// Keeps the stream settings a LIVE replaced in the OS keychain until they are back (#533), so a crash
// or a shutdown does not lose them. They hold stream keys: never log or return them.
import { maskInLogs } from "../log.ts";
import type { SecretStore } from "../secrets/index.ts";
import type { GoLiveDeps, KeptBackup } from "./flow/index.ts";

const NAME = "golive.backup";
/** Windows Credential Manager takes 2560 bytes of UTF-16. */
const MAX_CHARS = 1280;

/** A JSON replacer and reviver: every key and password inside is masked in the log file. */
const masked = (name: string, value: unknown) => {
  if (typeof value === "string" && /key|password/i.test(name)) maskInLogs(value);
  return value;
};

export const backupKeeper = (
  secrets: SecretStore,
  target: NonNullable<GoLiveDeps["keeper"]>["target"],
): NonNullable<GoLiveDeps["keeper"]> => ({
  target,
  async load() {
    const raw = await secrets.get(NAME);
    if (!raw) return undefined;
    try {
      return JSON.parse(raw, masked) as KeptBackup;
    } catch {
      // The parser's error quotes the text, so it is not logged.
      await secrets.delete(NAME);
      return undefined;
    }
  },
  async save(kept) {
    const raw = JSON.stringify(kept, masked);
    // The store takes any refusal as "no keychain" and would stop using it for every other secret.
    if (raw.length > MAX_CHARS) throw new Error("the stream settings do not fit in the keychain");
    await secrets.set(NAME, raw);
  },
  clear: async () => void (await secrets.delete(NAME)),
});
