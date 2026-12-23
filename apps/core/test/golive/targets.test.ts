// SPDX-License-Identifier: AGPL-3.0-only
// Go Live targets (#75) against a fake obs-websocket v5 server (protocol from spikes #12 and #13).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createGoLiveFlow } from "../../src/golive/flow/index.ts";
import { aitumVerticalTarget, findAitumTikTok } from "../../src/golive/targets/aitum-vertical.ts";
import {
  clipboardTarget,
  detectTargets,
  obsMainTarget,
  obsSettings,
} from "../../src/golive/targets/index.ts";
import { toMessage } from "../../src/messages.ts";
import { connectObs, OBS_DEFAULT_URL } from "../../src/obs/client.ts";
import { challengeResponse } from "../../src/sources/protocol-auth.ts";
import { fakeProvider } from "./fakes.ts";

const PASSWORD = "obs-pass";
const SALT = "c2FsdA==";
const CHALLENGE = "Y2hhbGxlbmdl";
const SERVER = "rtmps://push-rtmp.example.invalid:443/game/";
const KEY = "stream-SECRETKEY-0123456789";

// biome-ignore lint/suspicious/noExplicitAny: protocol frames are untyped JSON
type Frame = any;

interface State {
  auth: boolean;
  streaming: boolean;
  service: { streamServiceType: string; streamServiceSettings: Record<string, unknown> };
  aitum: null | { streaming: boolean; outputs: Record<number, { server: string; key: string }> };
  requests: Frame[];
  /** Makes SetStreamServiceSettings drop the key (read-back mismatch). */
  dropKey?: boolean;
}

let state: State;
const TWITCH = {
  streamServiceType: "rtmp_common",
  streamServiceSettings: {
    service: "Twitch",
    server: "auto",
    key: "live_twitch_key",
    bwtest: false,
  },
};

class FakeObs {
  static sockets: FakeObs[] = [];
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number; reason: string }) => void;
  onerror?: (e: unknown) => void;
  closed = false;

  constructor(
    readonly url: string,
    readonly protocol?: string,
  ) {
    FakeObs.sockets.push(this);
    this.recv(0, {
      obsWebSocketVersion: "5.7.6",
      rpcVersion: 1,
      ...(state.auth ? { authentication: { salt: SALT, challenge: CHALLENGE } } : {}),
    });
  }

  recv(op: number, d: Frame) {
    queueMicrotask(() => !this.closed && this.onmessage?.({ data: JSON.stringify({ op, d }) }));
  }

  send(raw: string) {
    const { op, d } = JSON.parse(raw);
    if (op === 1) {
      if (state.auth && d.authentication !== challengeResponse(PASSWORD, SALT, CHALLENGE)) {
        this.closed = true;
        queueMicrotask(() => this.onclose?.({ code: 4009, reason: "Authentication failed." }));
        return;
      }
      return this.recv(2, { negotiatedRpcVersion: 1 });
    }
    if (op !== 6) return;
    state.requests.push(d);
    const ok = (responseData?: object) =>
      this.recv(7, {
        requestType: d.requestType,
        requestId: d.requestId,
        requestStatus: { result: true, code: 100 },
        responseData,
      });
    const fail = (code: number, comment: string) =>
      this.recv(7, {
        requestType: d.requestType,
        requestId: d.requestId,
        requestStatus: { result: false, code, comment },
      });
    const data = d.requestData ?? {};
    switch (d.requestType) {
      case "GetStreamStatus":
        return ok({ outputActive: state.streaming });
      case "GetStreamServiceSettings":
        return ok(structuredClone(state.service));
      case "SetStreamServiceSettings": {
        if (state.streaming)
          return fail(500, "You cannot change stream service settings while streaming.");
        const settings = structuredClone(data.streamServiceSettings);
        if (state.dropKey) delete settings.key;
        state.service = {
          streamServiceType: data.streamServiceType,
          streamServiceSettings: settings,
        };
        return ok();
      }
      case "CallVendorRequest": {
        if (!state.aitum || data.vendorName !== "aitum-vertical-canvas")
          return fail(600, "No vendor was found");
        const a = state.aitum;
        const r = data.requestData ?? {};
        const out = a.outputs[r.index] ?? { server: "", key: "" };
        a.outputs[r.index] = out;
        const reply = (responseData: object) =>
          ok({ vendorName: data.vendorName, requestType: data.requestType, responseData });
        switch (data.requestType) {
          case "version":
            return reply({ version: "1.6.4" });
          case "status":
            return reply({ streaming: a.streaming, recording: false });
          case "update_stream_server":
            if (r.width !== 1080 || r.height !== 1920) return reply({ success: false });
            out.server = r.stream_server;
            return reply({ success: true });
          case "update_stream_key":
            if (!r.stream_key) return reply({ success: false, error: "'stream_key' not set" });
            out.key = r.stream_key;
            return reply({ success: true });
          default:
            return fail(602, "unknown vendor request");
        }
      }
      case "GetSceneList":
        // obs-websocket lists scenes bottom-up: the highest sceneIndex is the top of OBS's list.
        return ok({
          currentProgramSceneName: "Gameplay",
          scenes: [
            { sceneIndex: 0, sceneName: "BRB", sceneUuid: "u0" },
            { sceneIndex: 1, sceneName: "Gameplay", sceneUuid: "u1" },
          ],
        });
      case "GetSourceScreenshot":
        if (data.sourceName !== "Gameplay")
          return fail(600, `No source was found by the name of \`${data.sourceName}\`.`);
        return ok({ imageData: `data:image/${data.imageFormat};base64,/9j/AA==` });
      default:
        return fail(204, "Unknown request type");
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    queueMicrotask(() => this.onclose?.({ code: 1000, reason: "" }));
  }
}

const AITUM_ORIGINAL = { server: "rtmps://old.invalid/game", key: "old-aitum-key-1234567890" };

const tempDirs: string[] = [];
afterAll(() => {
  for (const d of tempDirs) rmSync(d, { recursive: true, force: true });
});

function aitumConfig(outputs = [{ name: "Kick" }, { name: "My TikTok", ...AITUM_ORIGINAL }]) {
  const dir = mkdtempSync(join(tmpdir(), "hd-aitum-"));
  tempDirs.push(dir);
  const path = join(dir, "config.json");
  writeFileSync(
    path,
    JSON.stringify({
      canvas: [
        {
          width: 1080,
          height: 1920,
          stream_outputs: outputs.map((o) => ({
            name: o.name,
            stream_server: "server" in o ? o.server : "",
            stream_key: "key" in o ? o.key : "",
          })),
        },
      ],
    }),
  );
  return path;
}

const secrets = (pw: string | null = PASSWORD) => ({ get: async () => pw });
const opts = { url: "ws://fake:4455", WebSocket: FakeObs as never };
const connect = () => connectObs({ ...opts, password: PASSWORD });

beforeEach(() => {
  FakeObs.sockets = [];
  state = {
    auth: true,
    streaming: false,
    service: structuredClone(TWITCH),
    aitum: { streaming: false, outputs: { 1: { ...AITUM_ORIGINAL } } },
    requests: [],
  };
});

describe("connectObs", () => {
  it("identifies with the protocol challenge-response and runs requests", async () => {
    const obs = await connect();
    expect(FakeObs.sockets[0]?.protocol).toBe("obswebsocket.json");
    expect(await obs.request("GetStreamStatus")).toEqual({ outputActive: false });
    obs.close();
  });

  it("rejects a wrong password with a readable error", async () => {
    await expect(connectObs({ ...opts, password: "nope" })).rejects.toThrow(
      /rejected the WebSocket password/,
    );
  });

  it("asks for the password when OBS requires one", async () => {
    await expect(connectObs({ ...opts, password: null })).rejects.toThrow(
      /requires a WebSocket password/,
    );
  });

  it("works without a password when auth is off", async () => {
    state.auth = false;
    const obs = await connectObs({ ...opts, password: null });
    expect(await obs.request("GetStreamStatus")).toEqual({ outputActive: false });
  });

  it("rejects failed requests and pending ones on close", async () => {
    const obs = await connect();
    await expect(obs.request("Nope")).rejects.toThrow(/Nope: 204/);
    obs.close();
    await expect(obs.request("GetStreamStatus")).rejects.toThrow(/Not connected to OBS/);
  });
});

describe("obs-main target", () => {
  it("backs up, applies rtmp_custom, restores the full object and verifies", async () => {
    const t = obsMainTarget(connect);
    await t.check();
    await t.apply(SERVER, KEY);
    expect(state.service).toEqual({
      streamServiceType: "rtmp_custom",
      streamServiceSettings: { server: SERVER, key: KEY, use_auth: false },
    });
    await t.restore();
    expect(state.service).toEqual(TWITCH);
    t.close();
  });

  it("refuses while OBS is streaming", async () => {
    state.streaming = true;
    const t = obsMainTarget(connect);
    await expect(t.check()).rejects.toThrow(/already streaming/);
    await expect(t.apply(SERVER, KEY)).rejects.toThrow(/already streaming/);
    expect(state.service).toEqual(TWITCH);
    expect(await t.isStreaming()).toBe(true);
  });

  it("restore is a no-op when nothing was applied", async () => {
    const t = obsMainTarget(connect);
    await t.restore();
    expect(state.requests).toEqual([]);
  });

  it("fails readably on a read-back mismatch without leaking the key, and restores", async () => {
    state.dropKey = true;
    const t = obsMainTarget(connect);
    const err = await t.apply(SERVER, KEY).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/did not keep/);
    expect((err as Error).message).not.toContain(KEY);
  });
});

describe("Go Live flow with the obs-main target (#514)", () => {
  it("gives the user's own settings back after a LIVE ended while OBS streams", async () => {
    const saved = new Map<string, unknown>([["golive.enabled", true]]);
    const flow = await createGoLiveFlow({
      provider: fakeProvider(),
      targets: async () => [obsMainTarget(connect)],
      settings: { get: async (k) => saved.get(k), set: async (k, v) => void saved.set(k, v) },
      pollMs: 5,
    });
    const go = { title: "Late night", category: { id: "", name: "Other" } };
    await flow.start(go);
    state.streaming = true;
    await flow.end();
    expect(state.service.streamServiceType).toBe("rtmp_custom");
    state.streaming = false;
    await expect.poll(() => state.service).toEqual(TWITCH);
    // The next LIVE backs up the user's settings again, not a stale TikTok key.
    await expect.poll(async () => (await flow.status()).ended?.restored).toBe(true);
    await flow.start(go);
    await flow.close();
    expect(state.service).toEqual(TWITCH);
  });
});

describe("a backup kept by an earlier process (#533)", () => {
  // What a crash leaves: the settings applied, and only the kept copy.
  const crash = async (make: () => ReturnType<typeof obsMainTarget>) => {
    let kept: unknown;
    await make().apply(SERVER, KEY, async (b) => {
      kept = JSON.parse(JSON.stringify(b));
    });
    return kept;
  };

  it("obs-main: a new target gives the settings back", async () => {
    const kept = await crash(() => obsMainTarget(connect));
    expect(state.service.streamServiceSettings.key).toBe(KEY);
    await obsMainTarget(connect).restore(kept);
    expect(state.service).toEqual(TWITCH);
  });

  it("obs-main: settings the user changed since are left alone", async () => {
    const kept = await crash(() => obsMainTarget(connect));
    const mine = { ...TWITCH, streamServiceSettings: { service: "YouTube", key: "new-key" } };
    state.service = structuredClone(mine);
    await obsMainTarget(connect).restore(kept);
    expect(state.service).toEqual(mine);
  });

  it("obs-main: the copy is made before anything changes", async () => {
    const seen: unknown[] = [];
    await obsMainTarget(connect).apply(SERVER, KEY, async () => {
      seen.push(structuredClone(state.service));
    });
    expect(seen).toEqual([TWITCH]);
  });

  it("aitum-vertical: gives them back, unless its file has another key", async () => {
    const path = aitumConfig();
    const kept = await crash(() => aitumVerticalTarget(connect, path));
    await aitumVerticalTarget(connect, path).restore(kept);
    expect(state.aitum?.outputs[1]).toEqual(AITUM_ORIGINAL);

    await crash(() => aitumVerticalTarget(connect, path));
    const changed = aitumConfig([
      { name: "Kick" },
      { name: "TikTok", server: "rtmp://x", key: "k2" },
    ]);
    await aitumVerticalTarget(connect, changed).restore(kept);
    expect(state.aitum?.outputs[1]?.key).toBe(KEY);
  });
});

describe("aitum-vertical target", () => {
  it("finds the TikTok output by name in config.json", () => {
    expect(findAitumTikTok(aitumConfig())).toMatchObject({
      sel: { width: 1080, height: 1920, index: 1 },
      name: "My TikTok",
    });
    expect(findAitumTikTok(aitumConfig([{ name: "Kick" }]))).toBeUndefined();
    expect(findAitumTikTok("/nonexistent/config.json")).toBeUndefined();
  });

  it("applies server + key by index, then restores the config.json originals", async () => {
    const t = aitumVerticalTarget(connect, aitumConfig());
    expect(t.label).toBe('Aitum Vertical "My TikTok"');
    await t.check();
    await t.apply(SERVER, KEY);
    expect(state.aitum?.outputs[1]).toEqual({ server: SERVER, key: KEY });
    await t.restore();
    expect(state.aitum?.outputs[1]).toEqual(AITUM_ORIGINAL);
    await t.restore(); // second call is a no-op
  });

  it("refuses while the vertical canvas is streaming", async () => {
    state.aitum = { streaming: true, outputs: { 1: { ...AITUM_ORIGINAL } } };
    const t = aitumVerticalTarget(connect, aitumConfig());
    await expect(t.apply(SERVER, KEY)).rejects.toThrow(/already streaming/);
    expect(state.aitum.outputs[1]).toEqual(AITUM_ORIGINAL);
    expect(await t.isStreaming()).toBe(true);
  });

  it("treats success:false as an error without leaking the key, and rolls back", async () => {
    const t = aitumVerticalTarget(connect, aitumConfig());
    const err = await t.apply(SERVER, "").catch((e: Error) => e);
    expect((err as Error).message).toMatch(/update_stream_key failed: 'stream_key' not set/);
    expect(state.aitum?.outputs[1]).toEqual(AITUM_ORIGINAL);
  });

  it("skips restoring an empty original (Aitum rejects empty values)", async () => {
    const t = aitumVerticalTarget(connect, aitumConfig([{ name: "TikTok" }]));
    await t.apply(SERVER, KEY);
    await t.restore();
    const last = state.requests.at(-1);
    expect(last.requestData.requestType).toBe("update_stream_key");
    expect(last.requestData.requestData.stream_key).toBe(KEY);
  });
});

describe("clipboard target", () => {
  it("is a no-op that cannot tell whether it streams", async () => {
    const t = clipboardTarget();
    await t.check();
    await t.apply(SERVER, KEY);
    await t.restore();
    expect(await t.isStreaming()).toBeUndefined();
  });
});

describe("detectTargets", () => {
  const ids = async (o: Partial<Parameters<typeof detectTargets>[0]> = {}) =>
    (
      await detectTargets({ secrets: secrets(), ...opts, aitumConfigPath: aitumConfig(), ...o })
    ).map((t) => t.id);

  it("prefers Aitum TikTok, then OBS main, then the clipboard", async () => {
    expect(await ids()).toEqual(["aitum-vertical", "obs-main", "clipboard"]);
    expect(FakeObs.sockets.every((s) => s.closed)).toBe(true);
  });

  const why = async (o: Partial<Parameters<typeof detectTargets>[0]> = {}) => {
    const r = await detectTargets({
      secrets: secrets(),
      ...opts,
      aitumConfigPath: aitumConfig(),
      ...o,
    });
    return Object.fromEntries(Object.entries(r.why ?? {}).map(([id, e]) => [id, toMessage(e)]));
  };

  it("skips Aitum without a TikTok output or without the vendor, and says why (#259)", async () => {
    expect(await ids({ aitumConfigPath: "/nonexistent/config.json" })).toEqual([
      "obs-main",
      "clipboard",
    ]);
    expect(await why({ aitumConfigPath: "/nonexistent/config.json" })).toEqual({
      "aitum-vertical": { code: "aitum.noConfig", params: { path: "/nonexistent/config.json" } },
    });
    expect(await why({ aitumConfigPath: aitumConfig([{ name: "Kick" }]) })).toEqual({
      "aitum-vertical": { code: "aitum.noOutput" },
    });
    state.aitum = null;
    expect(await ids()).toEqual(["obs-main", "clipboard"]);
    expect(await why()).toEqual({ "aitum-vertical": { code: "aitum.notLoaded" } });
  });

  it("falls back to the clipboard when OBS is unreachable or the password is wrong", async () => {
    expect(await ids({ secrets: secrets("wrong") })).toEqual(["clipboard"]);
    const wrong = { code: "source.wrongPassword", params: { service: "OBS" } };
    expect(await why({ secrets: secrets("wrong") })).toMatchObject({
      "aitum-vertical": wrong,
      "obs-main": wrong,
    });
    const Refused = class {
      constructor() {
        throw new Error("ECONNREFUSED");
      }
    };
    expect((await why({ WebSocket: Refused as never }))["obs-main"]).toEqual({
      code: "golive.obsOffline",
      params: { url: "ws://fake:4455" },
    });
  });

  it("reads the OBS password from the keychain entry obs.password", async () => {
    const names: string[] = [];
    await detectTargets({
      secrets: {
        get: async (n) => {
          names.push(n);
          return PASSWORD;
        },
      },
      ...opts,
      aitumConfigPath: aitumConfig(),
    });
    expect(names).toContain("obs.password");
  });
});

describe("obsSettings (#180)", () => {
  const store = () => {
    const m = new Map<string, unknown>();
    return {
      get: async (k: string) => m.get(k),
      set: async (k: string, v: unknown) => void m.set(k, v),
    };
  };

  it("defaults the URL, saves a custom one and clears it back to the default", async () => {
    const obs = obsSettings({ settings: store(), secrets: secrets(), WebSocket: FakeObs as never });
    expect(await obs.url()).toBe(OBS_DEFAULT_URL);
    await obs.setUrl("ws://192.168.1.5:4455");
    expect(await obs.url()).toBe("ws://192.168.1.5:4455");
    await obs.setUrl(null);
    expect(await obs.url()).toBe(OBS_DEFAULT_URL);
  });

  it("tests the connection: connected / wrong password / unreachable", async () => {
    const make = (pw: string | null) =>
      obsSettings({ settings: store(), secrets: secrets(pw), WebSocket: FakeObs as never });
    expect(await make(PASSWORD).test("ws://fake:4455")).toBe("connected");
    expect(FakeObs.sockets.every((s) => s.closed)).toBe(true);
    expect(await make("wrong").test()).toBe("wrong_password");
    expect(await make(null).test()).toBe("wrong_password");
    state.auth = false;
    expect(await make(null).test()).toBe("connected");
    const Broken = class {
      constructor() {
        throw new Error("ECONNREFUSED");
      }
    };
    const down = obsSettings({ settings: store(), secrets: secrets(), WebSocket: Broken as never });
    expect(await down.test()).toBe("unreachable");
  });

  it("lists the scenes in OBS's order and closes the connection (#415)", async () => {
    const obs = obsSettings({ settings: store(), secrets: secrets(), WebSocket: FakeObs as never });
    expect(await obs.scenes()).toEqual(["Gameplay", "BRB"]);
    expect(FakeObs.sockets.every((s) => s.closed)).toBe(true);
  });

  it("takes one scene screenshot, 1920 px wide, as a data URI (#415)", async () => {
    const obs = obsSettings({ settings: store(), secrets: secrets(), WebSocket: FakeObs as never });
    expect(await obs.screenshot("Gameplay")).toBe("data:image/jpg;base64,/9j/AA==");
    expect(state.requests.at(-1)).toMatchObject({
      requestType: "GetSourceScreenshot",
      requestData: { sourceName: "Gameplay", imageFormat: "jpg", imageWidth: 1920 },
    });
    expect(FakeObs.sockets.every((s) => s.closed)).toBe(true);
    const missing = await obs.screenshot("Nope").then(String, (e) => toMessage(e).code);
    expect(missing).toBe("obs.requestFailed");
    expect(FakeObs.sockets.every((s) => s.closed)).toBe(true);
  });

  it("fails with a readable reason when OBS is not connected (#415)", async () => {
    const Broken = class {
      constructor() {
        throw new Error("ECONNREFUSED");
      }
    };
    const down = obsSettings({ settings: store(), secrets: secrets(), WebSocket: Broken as never });
    const code = (p: Promise<unknown>) => p.then(String, (e) => toMessage(e).code);
    expect(await code(down.scenes())).toBe("source.unreachable");
    const locked = obsSettings({
      settings: store(),
      secrets: secrets("wrong"),
      WebSocket: FakeObs as never,
    });
    expect(await code(locked.scenes())).toBe("source.wrongPassword");
  });

  it("uses the saved URL for the test", async () => {
    const obs = obsSettings({ settings: store(), secrets: secrets(), WebSocket: FakeObs as never });
    await obs.setUrl("ws://10.0.0.2:4456");
    await obs.test();
    expect(FakeObs.sockets.at(-1)?.url).toBe("ws://10.0.0.2:4456");
  });
});
