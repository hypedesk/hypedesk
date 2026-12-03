// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { createI18n, overlayLanguage } from "../src/i18n.ts";

test("the Browser Source URL picks the language, English otherwise", () => {
  expect(overlayLanguage("?lang=es")).toBe("es");
  expect(overlayLanguage("?lang=fr")).toBe("en");
  expect(overlayLanguage("")).toBe("en");
});

test("createI18n is ready synchronously in the requested language", () => {
  expect(createI18n("es").language).toBe("es");
});
