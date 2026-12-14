// SPDX-License-Identifier: AGPL-3.0-only
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["{apps,packages}/*/test/**/*.test.{ts,tsx}", "scripts/test/**/*.test.ts"],
    setupFiles: ["apps/dashboard/test/support/setup.ts"],
  },
});
