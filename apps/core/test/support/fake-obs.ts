// SPDX-License-Identifier: AGPL-3.0-only
// One fake obs-websocket v5 server for the OBS control and Go Live tests (protocol from spikes #12 and #13).
// Pass `FakeObs` as the `WebSocket` option and drive it through the shared `obs` state.
import { challengeResponse } from "../../src/sources/protocol-auth.ts";

export const PASSWORD = "obs-pass";
const SALT = "c2FsdA==";
const CHALLENGE = "Y2hhbGxlbmdl";

// biome-ignore lint/suspicious/noExplicitAny: protocol frames are untyped JSON
type Frame = any;

export const TWITCH = {
  streamServiceType: "rtmp_common",
  streamServiceSettings: {
    service: "Twitch",
    server: "auto",
    key: "live_twitch_key",
    bwtest: false,
  },
};
export const AITUM_ORIGINAL = {
  server: "rtmps://old.invalid/game",
  key: "old-aitum-key-1234567890",
};

interface ObsState {
  /** false: OBS is not running, the socket errors out. */
  up: boolean;
  /** false: OBS has no password. */
  auth: boolean;
  scene: string;
  streaming: boolean;
  bytes: number;
  recording: boolean;
  /** false: an OBS without CreateRecordChapter (before 5.5, or not Hybrid MP4). */
  chapters: boolean;
  chapters_made: Frame[];
  service: { streamServiceType: string; streamServiceSettings: Record<string, unknown> };
  aitum: null | { streaming: boolean; outputs: Record<number, { server: string; key: string }> };
  requests: Frame[];
  /** Makes SetStreamServiceSettings drop the key (read-back mismatch). */
  dropKey?: boolean;
}

const fresh = (): ObsState => ({
  up: true,
  auth: true,
  scene: "Gameplay",
  streaming: false,
  bytes: 0,
  recording: false,
  chapters: true,
  chapters_made: [],
  service: structuredClone(TWITCH),
  aitum: { streaming: false, outputs: { 1: { ...AITUM_ORIGINAL } } },
  requests: [],
});

/** The server's state, shared by every socket; `resetFakeObs()` in a `beforeEach`. */
export const obs: ObsState = fresh();
export function resetFakeObs() {
  for (const k of Object.keys(obs)) delete (obs as unknown as Frame)[k];
  Object.assign(obs, fresh());
  FakeObs.sockets = [];
}

export class FakeObs {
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
    if (!obs.up) {
      queueMicrotask(() => {
        this.onerror?.({});
        this.onclose?.({ code: 1006, reason: "" });
      });
      return;
    }
    this.recv(0, {
      obsWebSocketVersion: "5.7.6",
      rpcVersion: 1,
      ...(obs.auth ? { authentication: { salt: SALT, challenge: CHALLENGE } } : {}),
    });
  }

  recv(op: number, d: Frame) {
    queueMicrotask(() => !this.closed && this.onmessage?.({ data: JSON.stringify({ op, d }) }));
  }

  send(raw: string) {
    const { op, d } = JSON.parse(raw);
    if (op === 1) {
      if (obs.auth && d.authentication !== challengeResponse(PASSWORD, SALT, CHALLENGE))
        return this.drop(4009);
      return this.recv(2, { negotiatedRpcVersion: 1 });
    }
    if (op !== 6) return;
    obs.requests.push(d);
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
      case "GetSceneList":
        // obs-websocket lists scenes bottom-up: the highest sceneIndex is the top of OBS's list.
        return ok({
          currentProgramSceneName: obs.scene,
          scenes: [
            { sceneIndex: 0, sceneName: "BRB", sceneUuid: "u0" },
            { sceneIndex: 1, sceneName: "Gameplay", sceneUuid: "u1" },
          ],
        });
      case "SetCurrentProgramScene":
        if (!["BRB", "Gameplay"].includes(data.sceneName)) return fail(600, "No source was found");
        obs.scene = data.sceneName;
        return ok();
      case "GetStats":
        return ok({
          cpuUsage: 12.345,
          memoryUsage: 900,
          activeFps: 59.94,
          renderSkippedFrames: 3,
          renderTotalFrames: 1000,
          outputSkippedFrames: 4,
          outputTotalFrames: 2000,
        });
      case "GetStreamStatus":
        return ok({
          outputActive: obs.streaming,
          outputBytes: obs.bytes,
          outputSkippedFrames: 5,
          outputTotalFrames: 3000,
        });
      case "GetRecordStatus":
        return ok({
          outputActive: obs.recording,
          outputPaused: false,
          outputTimecode: "00:01:02.500",
        });
      case "CreateRecordChapter":
        if (!obs.chapters) return fail(204, "Your request type is not valid.");
        obs.chapters_made.push(data);
        return ok();
      case "GetStreamServiceSettings":
        return ok(structuredClone(obs.service));
      case "SetStreamServiceSettings": {
        if (obs.streaming)
          return fail(500, "You cannot change stream service settings while streaming.");
        const settings = structuredClone(data.streamServiceSettings);
        if (obs.dropKey) delete settings.key;
        obs.service = {
          streamServiceType: data.streamServiceType,
          streamServiceSettings: settings,
        };
        return ok();
      }
      case "GetSourceScreenshot":
        if (data.sourceName !== "Gameplay")
          return fail(600, `No source was found by the name of \`${data.sourceName}\`.`);
        return ok({ imageData: `data:image/${data.imageFormat};base64,/9j/AA==` });
      case "CallVendorRequest": {
        if (!obs.aitum || data.vendorName !== "aitum-vertical-canvas")
          return fail(600, "No vendor was found");
        const a = obs.aitum;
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
      default:
        return fail(204, "Unknown request type");
    }
  }

  /** OBS closes the socket (quit, crash, auth failure). */
  drop(code = 1006) {
    if (this.closed) return;
    this.closed = true;
    queueMicrotask(() => this.onclose?.({ code, reason: "" }));
  }

  close() {
    this.drop(1000);
  }
}
