// SPDX-License-Identifier: AGPL-3.0-only
import { inspect } from "node:util";
import { describe, expect, test, vi } from "vitest";
import {
  KeychainUnavailableError,
  keychainBackend,
  type SecretBackend,
  type SecretName,
  SecretStore,
} from "../../src/secrets/index.ts";

const SECRET = "hunter2-very-secret";

function fakeBackend(): SecretBackend & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: vi.fn(async (name: string) => data.get(name) ?? null),
    set: vi.fn(async (name: string, value: string) => void data.set(name, value)),
    delete: vi.fn(async (name: string) => data.delete(name)),
  };
}

function missingBackend(): SecretBackend {
  const fail = async (): Promise<never> => {
    throw new KeychainUnavailableError(new Error("no Secret Service"));
  };
  return { get: vi.fn(fail), set: vi.fn(fail), delete: vi.fn(fail) };
}

describe("SecretStore", () => {
  test("set, get, status and delete through the backend", async () => {
    const backend = fakeBackend();
    const store = new SecretStore(backend);

    expect(await store.get("obs.password")).toBeNull();
    expect(await store.status("obs.password")).toBe("not set");

    await store.set("obs.password", SECRET);
    expect(backend.data.get("obs.password")).toBe(SECRET);
    expect(await store.get("obs.password")).toBe(SECRET);
    expect(await store.status("obs.password")).toBe("set");
    expect(await store.status("streamerbot.password")).toBe("not set");

    expect(await store.delete("obs.password")).toBe(true);
    expect(await store.delete("obs.password")).toBe(false);
    expect(await store.get("obs.password")).toBeNull();
    expect(store.persistent).toBe(true);
  });

  test("rejects names outside the closed set, such as stream keys", async () => {
    const backend = fakeBackend();
    const store = new SecretStore(backend);
    const streamKey = "obs.streamKey" as SecretName;

    await expect(store.set(streamKey, SECRET)).rejects.toThrow(/unknown secret/i);
    await expect(store.get(streamKey)).rejects.toThrow(/unknown secret/i);
    expect(backend.set).not.toHaveBeenCalled();
  });

  test("rejects an empty value", async () => {
    await expect(new SecretStore(fakeBackend()).set("obs.password", "")).rejects.toThrow();
  });

  test("falls back to session memory when no keychain is available", async () => {
    const backend = missingBackend();
    const store = new SecretStore(backend);

    await store.set("streamerbot.password", SECRET);
    expect(store.persistent).toBe(false);
    expect(await store.get("streamerbot.password")).toBe(SECRET);
    expect(await store.status("streamerbot.password")).toBe("set");
    expect(await store.delete("streamerbot.password")).toBe(true);
    expect(await store.get("streamerbot.password")).toBeNull();
    // Once unavailable, the keychain is not retried on every call.
    expect(backend.set).toHaveBeenCalledTimes(1);
    expect(backend.get).not.toHaveBeenCalled();
  });

  test("other backend errors propagate and do not switch to memory", async () => {
    const backend = fakeBackend();
    backend.get = async () => {
      throw new Error("boom");
    };
    const store = new SecretStore(backend);
    await expect(store.get("obs.password")).rejects.toThrow("boom");
    expect(store.persistent).toBe(true);
  });

  test("never exposes a value through serialization or inspection", async () => {
    const store = new SecretStore(missingBackend());
    await store.set("obs.password", SECRET);
    expect(JSON.stringify(store)).not.toContain(SECRET);
    expect(inspect(store, { depth: 10, showHidden: true })).not.toContain(SECRET);
  });
});

describe("keychainBackend", () => {
  test("a binding that fails to load is reported as unavailable", async () => {
    const backend = keychainBackend("HypeDesk-test", async () => {
      throw new Error("Cannot find native binding");
    });
    await expect(backend.get("obs.password")).rejects.toBeInstanceOf(KeychainUnavailableError);
  });

  test("errors from the native store are reported as unavailable, without the value", async () => {
    class Entry {
      async setPassword(): Promise<void> {
        throw new Error("Platform secure storage failure");
      }
    }
    const backend = keychainBackend("HypeDesk-test", async () => ({ AsyncEntry: Entry }) as never);
    const error = await backend.set("obs.password", SECRET).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(KeychainUnavailableError);
    expect(String(error)).not.toContain(SECRET);
    expect(inspect(error, { depth: 10 })).not.toContain(SECRET);
  });
});

// The real OS keychain is opt-in: CI runners have no unlocked keychain or Secret Service.
describe.runIf(process.env.HYPEDESK_KEYCHAIN_TEST === "1")("OS keychain round trip", () => {
  test("set, get and delete a real entry", async () => {
    const store = new SecretStore(keychainBackend("HypeDesk-test"));
    await store.set("obs.password", SECRET);
    expect(store.persistent).toBe(true);
    expect(await store.get("obs.password")).toBe(SECRET);
    expect(await store.delete("obs.password")).toBe(true);
    expect(await store.get("obs.password")).toBeNull();
  });
});
