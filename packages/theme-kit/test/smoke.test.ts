// SPDX-License-Identifier: MIT
import { expect, test } from "vitest";

test("entrypoint imports", async () => {
  await expect(import("@hypedesk/theme-kit")).resolves.toBeDefined();
});
