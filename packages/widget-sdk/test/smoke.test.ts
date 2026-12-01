// SPDX-License-Identifier: MIT
import { expect, test } from "vitest";

test("entrypoint imports", async () => {
  await expect(import("@hypedesk/widget-sdk")).resolves.toBeDefined();
});
