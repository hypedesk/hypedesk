// SPDX-License-Identifier: AGPL-3.0-only
// Where the TikTok server + key go (#75, spikes #12, #13): the Aitum Vertical "TikTok" output, OBS's
// main output, or the clipboard copy panel (#77). Used by the Go Live flow (#76).
import { existsSync } from "node:fs";
import type { StreamTarget, StreamTargetId } from "@hypedesk/shared";
import { OBS_URL_KEY } from "../../db/keys.ts";
import { MessageError, toMessage } from "../../messages.ts";
import {
  connectObs,
  OBS_DEFAULT_URL,
  type ObsClient,
  type ObsOptions,
  testObs,
} from "../../obs/client.ts";
import type { SecretStore } from "../../secrets/index.ts";
import {
  aitumConfigPath,
  aitumVendor,
  aitumVerticalTarget,
  findAitumTikTok,
} from "./aitum-vertical.ts";
import { obsMainTarget } from "./obs-main.ts";

export { aitumVerticalTarget, connectObs, obsMainTarget };

/**
 * Nothing is pushed: the copy panel (#77) shows `StreamSession.server`/`key` and the user pastes them
 * (Aitum Multistream, other apps). It cannot tell whether that stream is live.
 */
export const clipboardTarget = (): StreamTarget => ({
  id: "clipboard",
  label: "Copy server and key",
  check: async () => {},
  apply: async () => {},
  restore: async () => {},
  isStreaming: async () => undefined,
  close: () => {},
});

export interface DetectOptions extends Omit<ObsOptions, "password"> {
  secrets: Pick<SecretStore, "get">;
  aitumConfigPath?: string;
}

/** Why a target was left out: shown, with its fix, when the user picks it anyway (#259). */
export type DetectedTargets = StreamTarget[] & { why?: Partial<Record<StreamTargetId, Error>> };

/** Available targets in order of preference: Aitum Vertical TikTok > OBS main > clipboard (always). */
export async function detectTargets(opts: DetectOptions): Promise<DetectedTargets> {
  const { secrets, aitumConfigPath: configPath = aitumConfigPath(), ...obsOpts } = opts;
  const connect = async () =>
    connectObs({ ...obsOpts, password: await secrets.get("obs.password") });
  const targets: StreamTarget[] = [];
  const why: NonNullable<DetectedTargets["why"]> = {};
  const probe = await connect().catch((e) => {
    // A password error already names its fix; anything else means OBS or its WebSocket server is off.
    why["aitum-vertical"] = why["obs-main"] = /Password$/.test(toMessage(e).code)
      ? e
      : new MessageError("golive.obsOffline", { url: obsOpts.url ?? OBS_DEFAULT_URL });
    return undefined;
  });
  if (probe) {
    try {
      // The vendor only exists while the plugin is loaded (600 "No vendor was found" otherwise).
      if (!(await aitumVendor(probe, "version").catch(() => undefined)))
        why["aitum-vertical"] = new MessageError("aitum.notLoaded");
      else if (!existsSync(configPath))
        why["aitum-vertical"] = new MessageError("aitum.noConfig", { path: configPath });
      else if (!findAitumTikTok(configPath))
        why["aitum-vertical"] = new MessageError("aitum.noOutput");
      else targets.push(aitumVerticalTarget(connect, configPath));
      targets.push(obsMainTarget(connect));
    } finally {
      probe.close();
    }
  }
  targets.push(clipboardTarget());
  return Object.assign(targets, { why });
}

/** The target of a backup kept by an earlier process (#533): connects when it is used. */
export function keptTarget(
  id: StreamTargetId,
  connect: () => Promise<ObsClient>,
  configPath?: string,
): StreamTarget {
  if (id === "aitum-vertical") return aitumVerticalTarget(connect, configPath);
  return id === "obs-main" ? obsMainTarget(connect) : clipboardTarget();
}

/** The obs-websocket URL from settings (`obs.url`), or the default. */
export const obsUrl = async (settings: { get(key: string): Promise<unknown> }) =>
  ((await settings.get(OBS_URL_KEY)) as string | null) ?? OBS_DEFAULT_URL;

/** Connections → OBS (#180): the URL lives in settings (`obs.url`), the password in the keychain. */
export function obsSettings({
  settings,
  secrets,
  onUrlChange,
  ...opts
}: Omit<ObsOptions, "url" | "password"> & {
  settings: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
  secrets: Pick<SecretStore, "get">;
  /** The OBS connection (#62) reconnects to the new URL. */
  onUrlChange?: () => void;
}) {
  const url = () => obsUrl(settings);
  /** One connection per call, closed after: nothing polls OBS (#415). */
  const once = async <T>(run: (obs: ObsClient) => Promise<T>) => {
    const obs = await connectObs({
      ...opts,
      url: await url(),
      password: await secrets.get("obs.password"),
    });
    try {
      return await run(obs);
    } finally {
      obs.close();
    }
  };
  return {
    url,
    /** null goes back to the default. */
    setUrl: async (value: string | null) => {
      await settings.set(OBS_URL_KEY, value);
      onUrlChange?.();
    },
    test: async (value?: string) =>
      testObs({
        ...opts,
        url: value ?? (await url()),
        password: await secrets.get("obs.password"),
      }),
    /** Scene names in OBS's order (obs-websocket lists them bottom-up), for the editor preview (#415). */
    scenes: () =>
      once(async (obs) => {
        const { scenes } = await obs.request("GetSceneList");
        return (scenes as { sceneIndex: number; sceneName: string }[])
          .toSorted((a, b) => b.sceneIndex - a.sceneIndex)
          .map((s) => s.sceneName);
      }),
    /** A JPEG data URI of one scene, 1920 px wide (aspect kept), as the editor background (#415). */
    screenshot: (scene: string) =>
      once(async (obs) => {
        const { imageData } = await obs.request("GetSourceScreenshot", {
          sourceName: scene,
          imageFormat: "jpg",
          imageWidth: 1920,
          imageCompressionQuality: 80,
        });
        if (typeof imageData !== "string" || !imageData.startsWith("data:image/"))
          throw new MessageError("obs.requestFailed", {
            request: "GetSourceScreenshot",
            code: 0,
            comment: "no image",
          });
        return imageData;
      }),
  };
}
export type ObsSettings = ReturnType<typeof obsSettings>;
