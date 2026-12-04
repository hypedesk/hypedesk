// SPDX-License-Identifier: AGPL-3.0-only
// Wires the TikTok Go Live module (BRIEF §4): provider (#73) + targets (#75) → flow and routes (#76).
import { MessageError } from "../messages.ts";
import type { SecretStore } from "../secrets/index.ts";
import { goLiveRoutes } from "./api.ts";
import { createGoLiveFlow, type GoLiveSettings } from "./flow/index.ts";
import { createStreamlabsProvider, loadStreamlabsTokenFromPc } from "./streamlabs/index.ts";
import { detectTargets, obsSettings } from "./targets/index.ts";

export async function createGoLive({
  settings,
  secrets,
}: {
  settings: GoLiveSettings;
  secrets: SecretStore;
}) {
  const obs = obsSettings({ settings, secrets });
  const flow = await createGoLiveFlow({
    provider: createStreamlabsProvider({ secrets }),
    targets: async () => detectTargets({ secrets, url: await obs.url() }),
    settings,
  });
  const loadTokenFromPc = async () => {
    if (!(await loadStreamlabsTokenFromPc({ secrets })).found)
      throw new MessageError("golive.noStreamlabsLogin");
  };
  return { flow, routes: goLiveRoutes(flow, { loadTokenFromPc, obs }) };
}
