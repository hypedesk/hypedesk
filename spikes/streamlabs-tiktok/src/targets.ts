// SPDX-License-Identifier: AGPL-3.0-only
// Where the RTMP server + key go (decisions from spikes #12 and #13): the Aitum Vertical "TikTok" output,
// OBS's main output, or the clipboard. Each target remembers the original values in memory and restores them.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { connectObs, type Obs } from "../../obs-stream-key/src/obs";

export interface Target {
  name: string;
  /** Throws when it is unsafe to touch (e.g. that output is already streaming). */
  check(): Promise<void>;
  apply(server: string, key: string): Promise<void>;
  restore(): Promise<void>;
  /** Whether that output is streaming now; undefined when it cannot tell (clipboard). */
  isStreaming(): Promise<boolean | undefined>;
  close(): void;
}

const obsUrl = () => process.env.OBS_WS_URL ?? "ws://127.0.0.1:4455";
const connect = () => connectObs(obsUrl(), process.env.OBS_WS_PASSWORD || undefined);

const AITUM_VENDOR = "aitum-vertical-canvas";
const aitumConfigPath = () => join(process.env.APPDATA ?? "", "obs-studio", "plugin_config", "vertical-canvas", "config.json");

/** The Aitum Vertical stream output whose name contains "tiktok", from the plugin's config (no read request exists). */
export function findAitumTikTok(path = aitumConfigPath()) {
  if (!existsSync(path)) return undefined;
  const cfg = JSON.parse(readFileSync(path, "utf8"));
  const canvas = cfg.canvas?.[0];
  const index = (canvas?.stream_outputs ?? []).findIndex((o: { name?: string }) => /tiktok/i.test(o.name ?? ""));
  if (index < 0) return undefined;
  const out = canvas.stream_outputs[index];
  return {
    sel: { width: canvas.width as number, height: canvas.height as number, index },
    name: out.name as string,
    server: out.stream_server as string,
    key: out.stream_key as string,
  };
}

export function aitumTarget(): Target {
  const found = findAitumTikTok();
  if (!found) throw new Error("No Aitum Vertical stream output named TikTok (config.json)");
  let obs: Obs | undefined;
  const vendor = async (requestType: string, requestData: Record<string, unknown> = {}) => {
    obs ??= await connect();
    const r = await obs.request("CallVendorRequest", { vendorName: AITUM_VENDOR, requestType, requestData });
    return r.responseData as Record<string, unknown>;
  };
  return {
    name: `Aitum Vertical output #${found.sel.index} "${found.name}"`,
    async check() {
      const status = await vendor("status");
      if (status.streaming) throw new Error("Aitum Vertical is streaming already: not touching its output");
    },
    isStreaming: async () => Boolean((await vendor("status")).streaming),
    async apply(server, key) {
      await vendor("update_stream_server", { ...found.sel, stream_server: server });
      await vendor("update_stream_key", { ...found.sel, stream_key: key });
    },
    async restore() {
      await vendor("update_stream_server", { ...found.sel, stream_server: found.server });
      await vendor("update_stream_key", { ...found.sel, stream_key: found.key });
    },
    close: () => obs?.close(),
  };
}

export function mainOutputTarget(): Target {
  let obs: Obs | undefined;
  let original: { streamServiceType: string; streamServiceSettings: Record<string, unknown> } | undefined;
  const o = async () => (obs ??= await connect());
  return {
    name: "OBS main output",
    async check() {
      if ((await (await o()).request("GetStreamStatus")).outputActive) throw new Error("OBS is streaming already");
      original = await (await o()).request("GetStreamServiceSettings");
    },
    isStreaming: async () => Boolean((await (await o()).request("GetStreamStatus")).outputActive),
    async apply(server, key) {
      await (await o()).request("SetStreamServiceSettings", {
        streamServiceType: "rtmp_custom",
        streamServiceSettings: { server, key, use_auth: false },
      });
    },
    async restore() {
      if (original) await (await o()).request("SetStreamServiceSettings", original as never);
    },
    close: () => obs?.close(),
  };
}

/** Copies "server\nkey" to the clipboard through stdin (never on a command line). */
export function clipboardTarget(): Target {
  const copy = (text: string) => {
    const [cmd, args] = process.platform === "win32" ? ["clip", []] : process.platform === "darwin" ? ["pbcopy", []] : ["xclip", ["-selection", "clipboard"]];
    const r = spawnSync(cmd as string, args as string[], { input: text });
    if (r.status !== 0) throw new Error(`${cmd} failed`);
  };
  return {
    name: "clipboard",
    check: async () => {},
    isStreaming: async () => undefined,
    apply: async (server, key) => copy(`${server}\n${key}`),
    restore: async () => copy(""),
    close: () => {},
  };
}

export function pickTarget(kind: string): Target {
  if (kind === "aitum") return aitumTarget();
  if (kind === "main") return mainOutputTarget();
  if (kind === "clipboard") return clipboardTarget();
  if (kind === "auto") return findAitumTikTok() ? aitumTarget() : clipboardTarget();
  throw new Error(`unknown target ${kind} (auto | aitum | main | clipboard)`);
}
