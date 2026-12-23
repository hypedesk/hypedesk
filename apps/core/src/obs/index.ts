// SPDX-License-Identifier: AGPL-3.0-only
// OBS as a connection (#62, minimal part of #53): one obs-websocket session kept open with backoff,
// read on demand by the OBS widget (scenes, stream/record status, stats) and clip markers kept for
// the session. Requests: https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md
import { randomUUID } from "node:crypto";
import type { ConnectionStatus, Message } from "@hypedesk/shared";
import { MessageError, toMessage } from "../messages.ts";
import type { SecretStore } from "../secrets/index.ts";
import { createReconnector, FatalConnectionError, type Timers } from "../sources/reconnect.ts";
import { connectObs, type ObsClient, type ObsOptions } from "./client.ts";

export interface ObsStats {
  /** OBS process CPU, %. */
  cpu: number;
  fps: number;
  /** Frames skipped by rendering lag (GetStats render*). */
  renderSkipped: number;
  renderTotal: number;
  /** Frames skipped by encoding lag (GetStats output*). */
  encodingSkipped: number;
  encodingTotal: number;
  /** Frames dropped by the stream output (network). */
  dropped: number;
  droppedTotal: number;
  /** Stream bitrate since the previous read; absent on the first read or when not streaming. */
  bitrateKbps?: number;
}

export interface ObsMarker {
  id: string;
  at: number;
  note?: string;
  /** Recording timecode when OBS was recording. */
  timecode?: string;
  /** True when OBS also wrote a chapter into the recording (CreateRecordChapter). */
  chapter: boolean;
}

export interface ObsState {
  status: ConnectionStatus;
  detail?: Message;
  /** Present while connected. Scene names in OBS's order. */
  scenes?: string[];
  currentScene?: string;
  streaming?: boolean;
  recording?: boolean;
  stats?: ObsStats;
  markers: ObsMarker[];
}

export interface ObsControlOptions {
  url: () => Promise<string>;
  secrets: Pick<SecretStore, "get">;
  WebSocket?: ObsOptions["WebSocket"];
  timers?: Timers;
  random?: () => number;
  now?: () => number;
}

const OBS = { service: "OBS" };
const num = (v: unknown) => (typeof v === "number" ? v : 0);

const SAMPLE_MS = 1000;

export function createObsControl({
  url,
  secrets,
  WebSocket,
  timers,
  random,
  now = Date.now,
}: ObsControlOptions) {
  let client: ObsClient | undefined;
  let detail: Message | undefined;
  /** Last stream output sample, for the bitrate. */
  let sample: { bytes: number; at: number; bitrate?: number } | undefined;
  const markers: ObsMarker[] = [];

  const reconnector = createReconnector({
    timers,
    random,
    async open(onClose) {
      let c: ObsClient;
      try {
        c = await connectObs({
          url: await url(),
          password: await secrets.get("obs.password"),
          WebSocket,
          onClose,
        });
      } catch (e) {
        // Retrying cannot fix the password: wait for it to change (or a manual reconnect).
        const m = toMessage(e);
        if (m.code === "source.wrongPassword" || m.code === "source.needsPassword")
          throw new FatalConnectionError(m.code, m.params);
        throw e;
      }
      client = c;
      sample = undefined;
      return () => c.close();
    },
  });
  reconnector.onStatus((s, d) => {
    detail = d;
    if (s !== "connected") client = undefined;
  });

  const connected = () => {
    if (!client || client.closed) throw new MessageError("source.notConnected", OBS);
    return client;
  };

  return {
    get status() {
      return reconnector.status;
    },
    connect: () => reconnector.connect(),
    disconnect: () => reconnector.disconnect(),
    async reconnect() {
      await reconnector.disconnect();
      await reconnector.connect();
    },
    async state(): Promise<ObsState> {
      const base: ObsState = {
        status: reconnector.status,
        ...(detail ? { detail } : {}),
        markers: [...markers],
      };
      const c = client;
      if (!c || base.status !== "connected") return base;
      try {
        const [list, stats, stream, record] = await Promise.all(
          ["GetSceneList", "GetStats", "GetStreamStatus", "GetRecordStatus"].map((r) =>
            c.request(r),
          ),
        );
        const at = now();
        const bytes = num(stream?.outputBytes);
        const streaming = Boolean(stream?.outputActive);
        // One sample serves every reader: a second read within 1 s would divide a few bytes by a few
        // ms and drop the bitrate to 0, so it gets the last value instead (#513).
        let bitrate = streaming ? sample?.bitrate : undefined;
        if (!streaming) sample = undefined;
        else if (!sample || at - sample.at >= SAMPLE_MS) {
          bitrate =
            sample && bytes >= sample.bytes
              ? Math.round(((bytes - sample.bytes) * 8) / (at - sample.at)) // bits/ms = kbit/s
              : undefined;
          sample = { bytes, at, ...(bitrate !== undefined ? { bitrate } : {}) };
        }
        return {
          ...base,
          // obs-websocket lists scenes bottom-up: the highest sceneIndex is the top of OBS's list.
          scenes: ((list?.scenes ?? []) as { sceneIndex: number; sceneName: string }[])
            .toSorted((a, b) => b.sceneIndex - a.sceneIndex)
            .map((s) => s.sceneName),
          currentScene: String(list?.currentProgramSceneName ?? ""),
          streaming,
          recording: Boolean(record?.outputActive),
          stats: {
            cpu: num(stats?.cpuUsage),
            fps: num(stats?.activeFps),
            renderSkipped: num(stats?.renderSkippedFrames),
            renderTotal: num(stats?.renderTotalFrames),
            encodingSkipped: num(stats?.outputSkippedFrames),
            encodingTotal: num(stats?.outputTotalFrames),
            dropped: num(stream?.outputSkippedFrames),
            droppedTotal: num(stream?.outputTotalFrames),
            ...(bitrate !== undefined ? { bitrateKbps: bitrate } : {}),
          },
        };
      } catch (e) {
        return { ...base, detail: toMessage(e) };
      }
    },
    async setScene(sceneName: string) {
      await connected().request("SetCurrentProgramScene", { sceneName });
    },
    /** Always kept; while OBS records, also its timecode and, when supported, a record chapter. */
    async addMarker(note?: string): Promise<ObsMarker> {
      const marker: ObsMarker = {
        id: randomUUID(),
        at: now(),
        ...(note ? { note } : {}),
        chapter: false,
      };
      const c = client;
      // OBS off or dropping mid-request: the HypeDesk marker alone is still what the user asked for.
      const record = await c?.request("GetRecordStatus").catch(() => undefined);
      if (c && record?.outputActive) {
        marker.timecode = String(record.outputTimecode ?? "");
        // CreateRecordChapter needs obs-websocket 5.5 and a Hybrid MP4 recording (OBS 30.2):
        // elsewhere it fails, and the marker stays a HypeDesk one.
        marker.chapter = await c
          .request("CreateRecordChapter", note ? { chapterName: note } : {})
          .then(
            () => true,
            () => false,
          );
      }
      markers.push(marker);
      return marker;
    },
  };
}

export type ObsControl = ReturnType<typeof createObsControl>;
