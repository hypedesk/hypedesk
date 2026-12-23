// SPDX-License-Identifier: AGPL-3.0-only
// The backup of the user's stream settings in the keychain (#533): flow and keeper together.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Db, openDb, settings } from "../../src/db/index.ts";
import { createGoLiveFlow, type GoLiveFlow } from "../../src/golive/flow/index.ts";
import { backupKeeper } from "../../src/golive/keeper.ts";
import { redact } from "../../src/log.ts";
import { type SecretBackend, SecretStore } from "../../src/secrets/index.ts";
import { fakeProvider, fakeTarget, KEY } from "./fakes.ts";

let db: Db;
let flows: GoLiveFlow[];
let keychain: Map<string, string>;
let backend: SecretBackend;
beforeEach(async () => {
  db = await openDb();
  flows = [];
  keychain = new Map();
  backend = {
    get: async (n) => keychain.get(n) ?? null,
    set: async (n, v) => void keychain.set(n, v),
    delete: async (n) => keychain.delete(n),
  };
  vi.useFakeTimers();
});
afterEach(async () => {
  for (const f of flows) await f.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await db.destroy();
});

/** A core start: what it knows comes from the database and the keychain only. */
async function core(target = fakeTarget("obs-main"), provider = fakeProvider()) {
  const secrets = new SecretStore(backend);
  const clip = fakeTarget("clipboard");
  const flow = await createGoLiveFlow({
    provider,
    targets: async () => [target, clip],
    settings: settings(db),
    keeper: backupKeeper(secrets, () => target),
  });
  flows.push(flow);
  await flow.setEnabled(true);
  await vi.advanceTimersByTimeAsync(0);
  return { flow, target, provider, secrets };
}
const go = { title: "Late night", category: { id: "", name: "Other" } };
const NAME = "golive.backup";

test("kept during the LIVE only", async () => {
  const { flow } = await core();
  expect(keychain.has(NAME)).toBe(false);
  await flow.start(go);
  expect(JSON.parse(keychain.get(NAME) ?? "")).toEqual({
    targetId: "obs-main",
    backup: { previous: "mine", key: KEY },
  });
  await flow.end();
  expect(keychain.has(NAME)).toBe(false);
});

test("after a crash the next start restores it, once OBS is there", async () => {
  await (await core()).flow.start(go);
  // The first core is gone without close().
  const target = fakeTarget("obs-main");
  target.restore.mockRejectedValue(new Error("OBS is closed"));
  target.isStreaming.mockRejectedValue(new Error("OBS is closed"));
  const { flow, provider } = await core(target);
  expect((await flow.status()).ended).toMatchObject({
    reason: "interrupted",
    restored: false,
    restorePending: true,
  });
  await flow.status();
  expect(provider.status).toHaveBeenCalledTimes(1);
  expect(keychain.has(NAME)).toBe(true);

  target.restore.mockResolvedValue(undefined);
  await vi.advanceTimersByTimeAsync(3000);
  expect(target.restore).toHaveBeenLastCalledWith({ previous: "mine", key: KEY });
  expect((await flow.status()).ended).toMatchObject({ reason: "interrupted", restored: true });
  expect(keychain.has(NAME)).toBe(false);
});

test("a shutdown that cannot restore leaves the backup for the next start", async () => {
  const { flow, target } = await core();
  await flow.start(go);
  target.streaming = true;
  await flow.close();
  expect(keychain.has(NAME)).toBe(true);
});

test("copy and paste while a restore waits does not delete its backup", async () => {
  await (await core()).flow.start(go);
  await settings(db).set("golive.session", null);
  const target = fakeTarget("obs-main");
  target.restore.mockRejectedValue(new Error("OBS is closed"));
  const { flow } = await core(target);
  await expect(flow.start({ ...go, target: "obs-main" })).rejects.toThrow(/not back in/);
  await flow.start({ ...go, target: "clipboard" });
  await flow.end();
  expect(keychain.has(NAME)).toBe(true);
});

test("the user can give up on a restore, even with a try under way", async () => {
  await (await core()).flow.start(go);
  await settings(db).set("golive.session", null);
  const target = fakeTarget("obs-main");
  let fail: (e: Error) => void = () => {};
  target.restore.mockReturnValueOnce(new Promise((_, r) => (fail = r)));
  const { flow } = await core(target);
  await flow.discardRestore();
  fail(new Error("OBS is closed"));
  await vi.advanceTimersByTimeAsync(9000);
  expect(target.restore).toHaveBeenCalledTimes(1);
  expect((await flow.status()).ended).toBeUndefined();
  expect(keychain.has(NAME)).toBe(false);
  await flow.start(go);
});

test("settings too large for the Windows keychain: the LIVE works, and other secrets still do", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const target = fakeTarget("obs-main");
  target.apply.mockImplementation(async (_s, _k, keep) => keep?.({ previous: "x".repeat(2000) }));
  const { flow, secrets } = await core(target);
  await flow.start(go);
  expect(keychain.has(NAME)).toBe(false);
  expect(secrets.persistent).toBe(true);
  expect(log).toHaveBeenCalledOnce();
  await flow.end();
  expect(target.restore).toHaveBeenCalled();
});

test("the keys inside are masked in the log file, and a broken copy is dropped", async () => {
  const keeper = backupKeeper(new SecretStore(backend), () => fakeTarget());
  await keeper.save({ targetId: "obs-main", backup: { previous: { key: "my-own-twitch-key" } } });
  expect(redact("failed with my-own-twitch-key")).not.toContain("my-own-twitch-key");
  keychain.set(NAME, "{broken");
  expect(await keeper.load()).toBeUndefined();
  expect(keychain.has(NAME)).toBe(false);
});
