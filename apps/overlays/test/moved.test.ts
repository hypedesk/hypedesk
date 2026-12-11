// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { movedPage } from "../src/moved.ts";

test("the moved page names the widget that replaced the overlay, in the URL's language", () => {
  expect(movedPage("alerts", "?lang=es")).toContain("agregá el widget Alert Box");
  expect(movedPage("chat", "")).toContain("add the Chat widget");
  expect(movedPage("chat", "")).not.toContain("<script");
});
