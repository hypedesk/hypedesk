// SPDX-License-Identifier: AGPL-3.0-only
// Wires the TikTok Go Live module (BRIEF §4): provider (#73) + targets (#75) → flow and routes (#76).

import { goLiveRoutes } from "../api/golive.ts";
import { MessageError } from "../messages.ts";
import type { SecretStore } from "../secrets/index.ts";
import { createGoLiveFlow, type GoLivePreset, type GoLiveSettings } from "./flow/index.ts";
import { backupKeeper } from "./keeper.ts";
import { createStreamlabsProvider, loadStreamlabsTokenFromPc } from "./streamlabs/index.ts";
import { connectObs, detectTargets, keptTarget, obsSettings } from "./targets/index.ts";

export async function createGoLive({
  settings,
  secrets,
  onLive,
  onObsUrl,
}: {
  settings: GoLiveSettings;
  secrets: SecretStore;
  /** Title and category of each started LIVE (stream info, #311). */
  onLive?: (p: GoLivePreset) => void;
  /** Connections → OBS saved a new URL. */
  onObsUrl?: () => void;
}) {
  const obs = obsSettings({ settings, secrets, onUrlChange: onObsUrl });
  const flow = await createGoLiveFlow({
    provider: createStreamlabsProvider({ secrets }),
    targets: async () => detectTargets({ secrets, url: await obs.url() }),
    settings,
    keeper: backupKeeper(secrets, (id) =>
      keptTarget(id, async () =>
        connectObs({ url: await obs.url(), password: await secrets.get("obs.password") }),
      ),
    ),
    onLive,
  });
  const loadTokenFromPc = async () => {
    if (!(await loadStreamlabsTokenFromPc({ secrets })).found)
      throw new MessageError("golive.noStreamlabsLogin");
  };
  return { flow, routes: goLiveRoutes(flow, { loadTokenFromPc, obs }) };
}
