// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type Db, openDb, settings } from "../../src/db/index.ts";
import {
  createGoLiveFlow,
  type GoLiveFlow,
  type GoLivePreset,
} from "../../src/golive/flow/index.ts";
import { MessageError, toMessage } from "../../src/messages.ts";
import { fakeProvider, fakeTarget, KEY, SERVER } from "./fakes.ts";

let db: Db;
let flows: GoLiveFlow[] = [];
beforeEach(async () => {
  db = await openDb();
  vi.useFakeTimers();
});
afterEach(async () => {
  for (const f of flows) f.close();
  flows = [];
  vi.useRealTimers();
  await db.destroy();
});

async function setup({
  provider = fakeProvider(),
  targets = [fakeTarget()],
  onLive = vi.fn<(p: GoLivePreset) => void>(),
} = {}) {
  const flow = await createGoLiveFlow({
    provider,
    targets: async () => targets,
    settings: settings(db),
    onLive,
  });
  flows.push(flow);
  await flow.setEnabled(true);
  return { flow, provider, target: targets[0] as ReturnType<typeof fakeTarget>, targets };
}

const go = { title: "Late night", category: { id: "", name: "Other" } };

test("disabled by default: status says so and start is refused", async () => {
  const provider = fakeProvider();
  const flow = await createGoLiveFlow({
    provider,
    targets: async () => [],
    settings: settings(db),
  });
  flows.push(flow);
  expect(await flow.status()).toEqual({ enabled: false });
  await expect(flow.start(go)).rejects.toThrow(/not enabled/);
  expect(provider.status).not.toHaveBeenCalled();
});

test("status: access, every target (no detection), saved preset, no session", async () => {
  const targets = vi.fn(async () => [fakeTarget()]);
  const flow = await createGoLiveFlow({
    provider: fakeProvider(),
    targets,
    settings: settings(db),
  });
  flows.push(flow);
  await flow.setEnabled(true);
  expect(await flow.status()).toEqual({
    enabled: true,
    access: { access: "approved", user: "streamer" },
    targets: [
      { id: "aitum-vertical", label: "Aitum Vertical" },
      { id: "obs-main", label: "OBS main output" },
      { id: "clipboard", label: "Copy server and key" },
    ],
    lastTarget: null,
    preset: { title: "", category: { id: "", name: "Other" } },
    session: null,
    orphan: false,
  });
  // Status never connects to OBS: the target is checked when Go live is pressed.
  expect(targets).not.toHaveBeenCalled();
});

test("a successful start remembers the target for next time", async () => {
  const clip = fakeTarget("clipboard");
  const { flow } = await setup({ targets: [fakeTarget(), clip] });
  await flow.start({ ...go, target: "clipboard" });
  await flow.end();
  expect((await flow.status()).lastTarget).toBe("clipboard");
  // Automatic stays automatic.
  await flow.start(go);
  await flow.end();
  expect((await flow.status()).lastTarget).toBeNull();
});

test("a target whose apply fails is not remembered", async () => {
  const target = fakeTarget("obs-main");
  target.apply.mockRejectedValueOnce(new Error("OBS refused"));
  const { flow } = await setup({ targets: [target] });
  await expect(flow.start({ ...go, target: "obs-main" })).rejects.toThrow(/OBS refused/);
  expect((await flow.status()).lastTarget).toBeNull();
});

test("start: checks, starts, pushes to the target and persists the session id", async () => {
  const { flow, provider, target } = await setup();
  await flow.start({ ...go, category: { id: "42", name: "Chess" } });
  expect(target.check).toHaveBeenCalled();
  expect(provider.start).toHaveBeenCalledWith({ title: "Late night", category: "42" });
  expect(target.applied).toEqual({ server: SERVER, key: KEY });
  const s = await flow.status();
  expect(s).toMatchObject({
    session: { target: { id: "aitum-vertical" }, streaming: false, startedAt: Date.now() },
  });
  expect(JSON.stringify(s)).not.toContain(KEY);
  expect(await settings(db).get("golive.session")).toEqual({
    sessionId: "s1",
    targetId: "aitum-vertical",
    startedAt: Date.now(),
  });
  // Not saved unless asked.
  expect((await flow.status()).preset?.title).toBe("");
});

test("a started LIVE reports its title and category for stream info (#311)", async () => {
  const onLive = vi.fn<(p: GoLivePreset) => void>();
  const { flow } = await setup({ onLive });
  await flow.start({ ...go, category: { id: "42", name: "Celeste" } });
  expect(onLive).toHaveBeenCalledWith({
    title: "Late night",
    category: { id: "42", name: "Celeste" },
  });
});

test("a refused start reports nothing", async () => {
  const onLive = vi.fn<(p: GoLivePreset) => void>();
  const { flow, provider } = await setup({ onLive });
  provider.start.mockRejectedValueOnce(new Error("nope"));
  await expect(flow.start(go)).rejects.toThrow();
  expect(onLive).not.toHaveBeenCalled();
});

test("save: stores title and category (never the key) and pre-fills the next time", async () => {
  const { flow } = await setup();
  await flow.start({ ...go, category: { id: "42", name: "Chess" }, save: true });
  expect(await settings(db).get("golive.preset")).toEqual({
    title: "Late night",
    category: { id: "42", name: "Chess" },
  });
});

test("refuses to start when not approved, without touching the target", async () => {
  const { flow, provider, target } = await setup({
    provider: fakeProvider({ access: "relog" }),
  });
  const err = (await flow.start(go).catch((e) => e)) as MessageError;
  expect(err.msg).toEqual({ code: "golive.relog" });
  expect(err.message).toMatch(/log in to Streamlabs again/);
  expect(provider.start).not.toHaveBeenCalled();
  expect(target.apply).not.toHaveBeenCalled();
});

test("a busy target stops the flow before a session is opened", async () => {
  const target = fakeTarget();
  target.check.mockRejectedValueOnce(new Error("Aitum Vertical is streaming already"));
  const { flow, provider } = await setup({ targets: [target] });
  await expect(flow.start(go)).rejects.toThrow("Aitum Vertical is streaming already");
  expect(provider.start).not.toHaveBeenCalled();
});

test("a failed push ends the session again and never leaks the key in the error", async () => {
  const target = fakeTarget();
  target.apply.mockRejectedValueOnce(new Error(`OBS refused ${KEY}`));
  const { flow, provider } = await setup({ targets: [target] });
  const err = await flow.start(go).catch((e: Error) => e);
  expect(String(err)).not.toContain(KEY);
  expect(String(err)).toContain("live…(30 chars)");
  // The coded message the UI gets is redacted too.
  expect(JSON.stringify(toMessage(err))).not.toContain(KEY);
  expect(provider.end).toHaveBeenCalledWith("s1");
  expect(target.restore).toHaveBeenCalled();
  expect((await flow.status()).session).toBeNull();
  expect(await settings(db).get("golive.session")).toBeNull();
});

test("ends by itself when the target goes from streaming to idle, and restores it", async () => {
  const { flow, provider, target } = await setup();
  await flow.start(go);
  await vi.advanceTimersByTimeAsync(3000);
  expect(provider.end).not.toHaveBeenCalled(); // idle before it was ever live: keep waiting
  target.streaming = true;
  await vi.advanceTimersByTimeAsync(3000);
  expect((await flow.status()).session?.streaming).toBe(true);
  target.streaming = false;
  await vi.advanceTimersByTimeAsync(3000);
  expect(provider.end).toHaveBeenCalledWith("s1");
  expect(target.restore).toHaveBeenCalled();
  expect(target.close).toHaveBeenCalled();
  const s = await flow.status();
  expect(s.session).toBeNull();
  expect(s.ended).toMatchObject({ reason: "stream_stopped", restored: true });
  expect(await settings(db).get("golive.session")).toBeNull();
});

test("manual end; a second start while live is refused", async () => {
  const { flow, provider, target } = await setup();
  await flow.start(go);
  await expect(flow.start(go)).rejects.toThrow(/already live/);
  await flow.end();
  expect(provider.end).toHaveBeenCalledWith("s1");
  expect(target.restore).toHaveBeenCalled();
  expect((await flow.status()).ended).toMatchObject({ reason: "manual", restored: true });
});

test("a failed end keeps the session id so it can be retried", async () => {
  const { flow, provider } = await setup();
  await flow.start(go);
  provider.end.mockRejectedValueOnce(new Error("network down"));
  await expect(flow.end()).rejects.toThrow("network down");
  expect((await flow.status()).ended?.error).toEqual({
    code: "error.raw",
    params: { text: "network down" },
  });
  expect(await settings(db).get("golive.session")).toMatchObject({ sessionId: "s1" });
  expect((await flow.status()).orphan).toBe(true);
  await flow.end();
  expect(provider.end).toHaveBeenLastCalledWith("s1");
  expect((await flow.status()).orphan).toBe(false);
});

test("after a restart the persisted session is offered for ending", async () => {
  await settings(db).set("golive.session", {
    sessionId: "old",
    targetId: "obs-main",
    startedAt: 1,
  });
  const { flow, provider } = await setup();
  expect((await flow.status()).orphan).toBe(true);
  await expect(flow.start(go)).rejects.toThrow(/still open/);
  await flow.end();
  expect(provider.end).toHaveBeenCalledWith("old");
  expect((await flow.status()).orphan).toBe(false);
});

test("picks the requested target; copy() only answers for the clipboard target", async () => {
  const clip = fakeTarget("clipboard");
  const { flow } = await setup({ targets: [fakeTarget(), clip] });
  await flow.start({ ...go, target: "clipboard" });
  expect(clip.applied).toEqual({ server: SERVER, key: KEY });
  expect(flow.copy()).toEqual({ server: SERVER, key: KEY });
  await flow.end();
  expect(flow.copy()).toBeNull();
});

test("copy() is null for a non-clipboard target", async () => {
  const { flow } = await setup();
  await flow.start(go);
  expect(flow.copy()).toBeNull();
});

test("unknown target and no target are plain-language errors", async () => {
  const { flow } = await setup({ targets: [] });
  await expect(flow.start(go)).rejects.toThrow(/No place to stream/);
  await expect(flow.start({ ...go, target: "obs-main" })).rejects.toThrow(/not available/);
});

test("an unavailable target fails before a TikTok session is opened", async () => {
  const { flow, provider } = await setup({ targets: [fakeTarget("clipboard")] });
  const error = await flow.start({ ...go, target: "aitum-vertical" }).catch((e) => e);
  expect(toMessage(error)).toEqual({
    code: "golive.targetUnavailable",
    params: { target: "Aitum Vertical" },
  });
  expect(provider.start).not.toHaveBeenCalled();
  expect((await flow.status()).lastTarget).toBeNull();
});

test("an unavailable target says why detection left it out (#259)", async () => {
  const targets = Object.assign([fakeTarget("clipboard")], {
    why: { "aitum-vertical": new MessageError("aitum.notLoaded") },
  });
  const { flow, provider } = await setup({ targets });
  const error = await flow.start({ ...go, target: "aitum-vertical" }).catch((e) => e);
  expect(toMessage(error).code).toBe("aitum.notLoaded");
  expect(provider.start).not.toHaveBeenCalled();
});

test("the error of a failed end is a message with the key masked in its params", async () => {
  const { flow, provider } = await setup();
  await flow.start(go);
  provider.end.mockRejectedValueOnce(new Error(`end refused for ${KEY}`));
  await expect(flow.end()).rejects.toThrow("live…(30 chars)");
  const { ended } = await flow.status();
  expect(ended?.error?.code).toBe("error.raw");
  expect(JSON.stringify(ended)).not.toContain(KEY);
  expect(ended?.error?.params?.text).toContain("live…(30 chars)");
});
