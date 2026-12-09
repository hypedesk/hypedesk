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

test("Spanish has every English text", async () => {
  const keys = (o: object, p = ""): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === "object" ? keys(v, `${p}${k}.`) : [`${p}${k}`],
    );
  const en = (await import("../src/locales/en.json")).default;
  const es = (await import("../src/locales/es.json")).default;
  expect(keys(es).sort()).toEqual(keys(en).sort());
});
