// SPDX-License-Identifier: AGPL-3.0-only
// Wires the TikTok Go Live module (BRIEF §4): provider (#73) + targets (#75) → flow and routes (#76).
import type { StreamKeyProvider, StreamTarget } from "@hypedesk/shared";
import type { SecretStore } from "../secrets/index.ts";
import { goLiveRoutes } from "./api.ts";
import { createGoLiveFlow, type GoLiveSettings } from "./flow/index.ts";

const NOT_YET = "The Streamlabs provider is not built in yet (#73)";
const pendingProvider: StreamKeyProvider = {
  id: "pending",
  status: async () => ({ access: "error", detail: NOT_YET }),
  categories: async () => [],
  start: async () => {
    throw new Error(NOT_YET);
  },
  end: async () => {
    throw new Error(NOT_YET);
  },
};

export async function createGoLive({
  settings,
  secrets: _secrets,
}: {
  settings: GoLiveSettings;
  secrets: SecretStore;
}) {
  // TODO(#73): `createStreamlabsProvider({ secrets })` from "./streamlabs/index.ts".
  const provider: StreamKeyProvider = pendingProvider;
  // TODO(#75): `() => detectTargets({ secrets })` from "./targets/index.ts".
  const targets = async (): Promise<StreamTarget[]> => [];
  // TODO(#73): `async () => { if (!(await loadStreamlabsTokenFromPc({ secrets })).found) throw new Error("No Streamlabs Desktop login found on this PC") }`.
  const loadTokenFromPc = undefined;
  const flow = await createGoLiveFlow({ provider, targets, settings });
  return { flow, routes: goLiveRoutes(flow, { loadTokenFromPc }) };
}
