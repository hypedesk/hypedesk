// SPDX-License-Identifier: AGPL-3.0-only
// Test entry (`@hypedesk/core/testing`): what the root e2e harness (e2e/harness.ts) needs to run
// the production core against fake sources, plus the folders of recorded source fixtures.
export { updateRoutes } from "./api/update.ts";
export { openDb, settings } from "./db/index.ts";
export { ENABLED_KEY } from "./db/keys.ts";
export { SecretStore } from "./secrets/index.ts";
export { challengeResponse } from "./sources/protocol-auth.ts";
export { BRIDGE_ACTION, createStreamerbotSource } from "./sources/streamerbot/index.ts";
export { createTikfinitySource } from "./sources/tikfinity/index.ts";
export { createUpdater } from "./update/index.ts";
export { releaseStatement } from "./update/signature.ts";

export const FIXTURES = {
  streamerbot: new URL("../test/sources/streamerbot/fixtures/", import.meta.url),
  tikfinity: new URL("../test/sources/tikfinity/fixtures/", import.meta.url),
};
