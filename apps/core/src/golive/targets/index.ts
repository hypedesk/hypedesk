// SPDX-License-Identifier: AGPL-3.0-only
// Where the TikTok server + key go (#75, spikes #12, #13): the Aitum Vertical "TikTok" output, OBS's
// main output, or the clipboard copy panel (#77). Used by the Go Live flow (#76).
import type { StreamTarget } from "@hypedesk/shared";
import type { SecretStore } from "../../secrets/index.ts";
import {
  aitumConfigPath,
  aitumVendor,
  aitumVerticalTarget,
  findAitumTikTok,
} from "./aitum-vertical.ts";
import { obsMainTarget } from "./obs-main.ts";
import { connectObs, type ObsOptions } from "./obs-websocket.ts";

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

/** Available targets in order of preference: Aitum Vertical TikTok > OBS main > clipboard (always). */
export async function detectTargets(opts: DetectOptions): Promise<StreamTarget[]> {
  const { secrets, aitumConfigPath: configPath = aitumConfigPath(), ...obsOpts } = opts;
  const connect = async () =>
    connectObs({ ...obsOpts, password: await secrets.get("obs.password") });
  const targets: StreamTarget[] = [];
  const probe = await connect().catch(() => undefined);
  if (probe) {
    try {
      // The vendor only exists while the plugin is loaded (600 "No vendor was found" otherwise).
      if (
        findAitumTikTok(configPath) &&
        (await aitumVendor(probe, "version").catch(() => undefined))
      )
        targets.push(aitumVerticalTarget(connect, configPath));
      targets.push(obsMainTarget(connect));
    } finally {
      probe.close();
    }
  }
  targets.push(clipboardTarget());
  return targets;
}
