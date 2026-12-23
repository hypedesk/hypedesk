// SPDX-License-Identifier: AGPL-3.0-only
// Secrets in the OS keychain (BRIEF §3, #52). Never log, export or print a value from here.
import { maskInLogs } from "../log.ts";

/**
 * Closed set: later phases add OAuth tokens and `euler.apiKey`. Stream keys are never stored, except
 * in `golive.backup` (#533): the user's own stream settings, only while a LIVE has replaced them.
 */
export const SECRET_NAMES = [
  "streamerbot.password",
  "obs.password",
  "streamlabs.token",
  "golive.backup",
] as const;
export type SecretName = (typeof SECRET_NAMES)[number];

export interface SecretBackend {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<boolean>;
}

/** No usable OS keychain: binding missing, no Secret Service (headless Linux), store locked. */
export class KeychainUnavailableError extends Error {
  constructor(cause: unknown) {
    super("No OS keychain is available", { cause });
    this.name = "KeychainUnavailableError";
  }
}

type Keyring = typeof import("@napi-rs/keyring");

export function keychainBackend(
  service = "HypeDesk",
  load: () => Promise<Keyring> = () => import("@napi-rs/keyring"),
): SecretBackend {
  const call = async <T>(
    name: string,
    op: (entry: InstanceType<Keyring["AsyncEntry"]>) => Promise<T>,
  ) => {
    try {
      const { AsyncEntry } = await load();
      // Pin Linux to the Secret Service: the keyutils fallback is lost on reboot.
      return await op(new AsyncEntry(service, name, { linux: { store: "secret-service" } }));
    } catch (error) {
      // keyring errors describe the store, never the password passed to it.
      throw new KeychainUnavailableError(error);
    }
  };
  return {
    get: (name) => call(name, (e) => e.getPassword()),
    set: (name, value) => call(name, (e) => e.setPassword(value)),
    delete: (name) => call(name, (e) => e.deletePassword()),
  };
}

/**
 * Falls back to session-only memory when the keychain is unavailable; `persistent` tells the UI
 * to warn. Outside the code that connects, only `status` ("set" / "not set") should be surfaced.
 */
export class SecretStore {
  #backend: SecretBackend;
  #memory: Map<string, string> | null = null;

  constructor(backend: SecretBackend = keychainBackend()) {
    this.#backend = backend;
  }

  get persistent(): boolean {
    return this.#memory === null;
  }

  async #run<T>(name: SecretName, op: (backend: SecretBackend) => Promise<T>): Promise<T> {
    if (!SECRET_NAMES.includes(name)) throw new TypeError(`Unknown secret: ${String(name)}`);
    if (this.#memory === null) {
      try {
        return await op(this.#backend);
      } catch (error) {
        if (!(error instanceof KeychainUnavailableError)) throw error;
        this.#memory = new Map();
      }
    }
    const memory = this.#memory;
    return op({
      get: async (n) => memory.get(n) ?? null,
      set: async (n, v) => void memory.set(n, v),
      delete: async (n) => memory.delete(n),
    });
  }

  async get(name: SecretName): Promise<string | null> {
    const value = await this.#run(name, (b) => b.get(name));
    // Whatever the code that connects does with it, the log file masks it (#244).
    maskInLogs(value);
    return value;
  }

  set(name: SecretName, value: string): Promise<void> {
    if (!value) return Promise.reject(new TypeError("A secret cannot be empty"));
    maskInLogs(value);
    return this.#run(name, (b) => b.set(name, value));
  }

  delete(name: SecretName): Promise<boolean> {
    return this.#run(name, (b) => b.delete(name));
  }

  async status(name: SecretName): Promise<"set" | "not set"> {
    return (await this.get(name)) === null ? "not set" : "set";
  }
}
