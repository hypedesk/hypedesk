// SPDX-License-Identifier: AGPL-3.0-only
// E2E smoke suite (#134): source → core → bus → API → dashboard / overlay in a real browser.
// Run with `bun run e2e` (builds the dashboard first). Chromium only; CI runs it on Ubuntu.
import { defineConfig, devices } from "@playwright/test";
import { CORE, FAKE } from "./apps/core/test/e2e/fake.ts";

export default defineConfig({
  testDir: "apps/core/test/e2e",
  // One core and one fake per run: specs share it, so they run one at a time.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  // No retries: a retry would hide a spec that depends on state another one left behind.
  retries: 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: CORE, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "bun run --filter @hypedesk/dashboard build && bun apps/core/test/e2e/harness.ts",
    url: `${FAKE}/ready`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: "pipe",
  },
});
