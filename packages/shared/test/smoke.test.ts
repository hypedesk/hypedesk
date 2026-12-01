// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";

test("entrypoint imports", async () => {
  await expect(import("@hypedesk/shared")).resolves.toBeDefined();
});
