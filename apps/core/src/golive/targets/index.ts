// SPDX-License-Identifier: AGPL-3.0-only
// Where the TikTok server + key go (#75, spikes #12, #13): the Aitum Vertical "TikTok" output, OBS's
// main output, or the clipboard copy panel (#77). Used by the Go Live flow (#76).
import { existsSync } from "node:fs";
import type { StreamTarget, StreamTargetId } from "@hypedesk/shared";
import { MessageError, toMessage } from "../../messages.ts";
import type { SecretStore } from "../../secrets/index.ts";
import {
  aitumConfigPath,
  aitumVendor,
  aitumVerticalTarget,
  findAitumTikTok,
} from "./aitum-vertical.ts";
import { obsMainTarget } from "./obs-main.ts";
import {
  connectObs,
  OBS_DEFAULT_URL,
  type ObsClient,
  type ObsOptions,
  testObs,
} from "./obs-websocket.ts";

export { aitumVerticalTarget, connectObs, obsMainTarget };

/** For logs and PR text: the first 4 characters and the length, never the whole secret. */
export const mask = (secret?: string) =>
  secret ? `${secret.slice(0, 4)}…(${secret.length})` : "<empty>";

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

/** Connections → OBS (#180): the URL lives in settings (`obs.url`), the password in the keychain. */
export function obsSettings({
  settings,
  secrets,
  ...opts
}: Omit<ObsOptions, "url" | "password"> & {
  settings: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
  secrets: Pick<SecretStore, "get">;
}) {
  const url = async () => ((await settings.get("obs.url")) as string | null) ?? OBS_DEFAULT_URL;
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
    setUrl: (value: string | null) => settings.set("obs.url", value),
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
