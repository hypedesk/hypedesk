// SPDX-License-Identifier: AGPL-3.0-only
// UNOFFICIAL: Aitum Vertical's obs-websocket vendor requests are undocumented (spike #13). Read from
// https://github.com/Aitum/obs-vertical-canvas (vertical-canvas.cpp, obs_module_post_load), plugin 1.6.4.
// Vendor "aitum-vertical-canvas": `status`, `update_stream_server`, `update_stream_key` with
// { width, height, index }. Replies `{ success: false, error? }` on failure. There is no read request:
// the original values come from plugin_config/vertical-canvas/config.json (written on OBS exit or
// when Aitum's settings dialog is confirmed), so restore cannot be read back, only acknowledged.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { StreamTarget } from "@hypedesk/shared";
import { MessageError } from "../../messages.ts";
import type { ObsClient } from "../../obs/client.ts";
import { lazyObs } from "./obs-main.ts";

const VENDOR = "aitum-vertical-canvas";

export const aitumConfigPath = () =>
  join(
    process.env.APPDATA ?? join(homedir(), "Library", "Application Support"),
    "obs-studio",
    "plugin_config",
    "vertical-canvas",
    "config.json",
  );

interface Found {
  sel: { width: number; height: number; index: number };
  name: string;
  server: string;
  key: string;
}

/** What `keep` gets: the output as it was, and the key that took its place. */
type Kept = { previous: Found; key: string };

/** The first vertical-canvas stream output whose name contains "tiktok". */
export function findAitumTikTok(path = aitumConfigPath()): Found | undefined {
  let cfg: {
    canvas?: { width: number; height: number; stream_outputs?: Record<string, string>[] }[];
  };
  try {
    cfg = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
  for (const canvas of cfg.canvas ?? []) {
    const outputs = canvas.stream_outputs ?? [];
    const index = outputs.findIndex((o) => /tiktok/i.test(o.name ?? ""));
    const out = outputs[index];
    if (out)
      return {
        sel: { width: canvas.width, height: canvas.height, index },
        name: out.name ?? "TikTok",
        server: out.stream_server ?? "",
        key: out.stream_key ?? "",
      };
  }
  return undefined;
}

export const aitumVendor = async (obs: ObsClient, requestType: string, requestData: object = {}) =>
  (await obs.request("CallVendorRequest", { vendorName: VENDOR, requestType, requestData }))
    .responseData ?? {};

export function aitumVerticalTarget(
  connect: () => Promise<ObsClient>,
  configPath = aitumConfigPath(),
): StreamTarget {
  const found = findAitumTikTok(configPath);
  if (!found) throw new MessageError("aitum.noOutput");
  const obs = lazyObs(connect);
  let backup: Found | undefined;

  const vendor = async (requestType: string, data: object = {}) =>
    aitumVendor(await obs.get(), requestType, data);
  const update = async (field: "server" | "key", value: string, { sel } = found) => {
    const r = await vendor(`update_stream_${field}`, { ...sel, [`stream_${field}`]: value });
    // `error` is Aitum's own text ("'stream_key' not set"); the value sent is never echoed.
    if (!r.success)
      throw r.error
        ? new MessageError("aitum.updateFailedBecause", { field, error: String(r.error) })
        : new MessageError("aitum.updateFailed", { field });
  };
  const isStreaming = async () => Boolean((await vendor("status")).streaming);
  const check = async () => {
    if (await isStreaming()) throw new MessageError("aitum.streaming");
  };
  const restore = async (kept?: unknown) => {
    if (kept) {
      const { previous, key } = kept as Kept;
      // The file has the session's key, or still the old one if OBS has not written it since.
      const now = findAitumTikTok(configPath)?.key;
      backup = now === undefined || now === key || now === previous.key ? previous : undefined;
    }
    if (!backup) return;
    const { server, key } = backup;
    // Aitum rejects empty values; an output that had none keeps the session's until edited.
    if (server) await update("server", server, backup);
    if (key) await update("key", key, backup);
    backup = undefined;
  };

  return {
    id: "aitum-vertical",
    label: `Aitum Vertical "${found.name}"`,
    check,
    async apply(server, key, keep) {
      await check();
      // Re-read now: the file may have changed since detection. Both values are always set (spike #13).
      backup = findAitumTikTok(configPath) ?? found;
      await keep?.({ previous: backup, key } satisfies Kept);
      try {
        await update("server", server);
        await update("key", key);
      } catch (e) {
        await restore().catch(() => {});
        throw e;
      }
    },
    restore,
    isStreaming,
    close: () => obs.close(),
  };
}
