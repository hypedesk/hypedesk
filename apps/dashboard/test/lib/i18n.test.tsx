// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom

import { MESSAGES_EN as EN, MESSAGE_CODES } from "@hypedesk/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { App } from "../../src/app/App.tsx";
import { i18n, initialLanguage } from "../../src/lib/i18n.ts";
import en from "../../src/lib/locales/en.json";
import es from "../../src/lib/locales/es.json";
import { fakeCore } from "../support/fake-core.ts";
import { fakeThemes } from "../support/fake-themes.ts";

afterEach(() => {
  localStorage.clear();
});

test("English by default, unsupported or missing choices fall back to it", () => {
  expect(i18n.language).toBe("en");
  expect(initialLanguage(null)).toBe("en");
  expect(initialLanguage("fr")).toBe("en");
  expect(initialLanguage("es")).toBe("es");
});

test("with nothing stored, a Spanish browser language picks Spanish (#290)", () => {
  expect(initialLanguage(null, "es-AR")).toBe("es");
  expect(initialLanguage(null, "ES")).toBe("es");
  expect(initialLanguage(null, "en-US")).toBe("en");
  expect(initialLanguage(null, "est")).toBe("en");
  // A stored choice wins over the browser.
  expect(initialLanguage("en", "es-AR")).toBe("en");
  expect(initialLanguage("fr", "es-AR")).toBe("es");
});

test("the language switch translates the UI and remembers the choice", () => {
  render(<App host={fakeCore().host} coreAddress="" themes={fakeThemes().themes} />);
  expect(screen.getByRole("button", { name: "Edit layout" })).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Language" }), {
    target: { value: "es" },
  });
  expect(screen.getByRole("combobox", { name: "Idioma" })).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Panel" }));
  expect(screen.getByRole("button", { name: "Editar diseño" })).toBeTruthy();
  expect(localStorage.getItem("hypedesk.language")).toBe("es");
  expect(document.documentElement.lang).toBe("es");
});

const keys = (o: object, prefix = ""): string[] =>
  Object.entries(o).flatMap(([k, v]) =>
    typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );

test("every locale has exactly the keys of en.json", () => {
  expect(keys(es).sort()).toEqual(keys(en).sort());
});

// Texts are for streamers (issue 530): these words are ours.
test("no text uses an internal word, and Spanish speaks with voseo", () => {
  const texts = (o: object): string[] =>
    Object.values(o).flatMap((v) => (typeof v === "object" ? texts(v) : [v]));
  const internal = /\b(core|payload|fixtures?|instances?|instancias?)\b/i;
  expect([...texts(en), ...texts(es)].filter((s) => internal.test(s))).toEqual([]);
  const tuteo = /\b(revisa|arrastra|haz|pulsa|presiona|elige|puedes|tienes|quieres|añad\w+)\b/i;
  expect(texts(es).filter((s) => tuteo.test(s))).toEqual([]);
});

// Messages from the core are codes (BRIEF §4, #181): each one needs a text in every locale, with the
// same {{placeholders}} as the core's English fallback.
const placeholders = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

test("every message code of the catalog is translated in en and es, with the same params", () => {
  const messageKeys = (locale: object) =>
    keys((locale as { messages?: object }).messages ?? {}).sort();
  const codes = [...MESSAGE_CODES].sort();
  expect(messageKeys(en)).toEqual(codes);
  expect(messageKeys(es)).toEqual(codes);
  for (const code of MESSAGE_CODES) {
    const fallback = placeholders(EN[code]);
    for (const lng of ["en", "es"]) {
      const text = i18n.getResource(lng, "translation", `messages.${code}`);
      expect(typeof text, `${lng} ${code}`).toBe("string");
      expect(placeholders(text), `${lng} ${code}`).toEqual(fallback);
    }
  }
});
