// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { App } from "../src/App.tsx";
import { i18n, initialLanguage, setLanguage } from "../src/i18n.ts";
import en from "../src/locales/en.json";
import es from "../src/locales/es.json";
import { fakeCore } from "./fake-core.ts";
import { fakeThemes } from "./fake-themes.ts";

afterEach(() => {
  act(() => setLanguage("en"));
  localStorage.clear();
  document.body.replaceChildren();
});

test("English by default, unsupported or missing choices fall back to it", () => {
  expect(i18n.language).toBe("en");
  expect(initialLanguage(null)).toBe("en");
  expect(initialLanguage("fr")).toBe("en");
  expect(initialLanguage("es")).toBe("es");
});

test("the language switch translates the UI and remembers the choice", () => {
  render(<App host={fakeCore().host} coreAddress="" themes={fakeThemes().themes} />);
  expect(screen.getByRole("button", { name: "Edit layout" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Settings" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Language" }), {
    target: { value: "es" },
  });
  expect(screen.getByRole("button", { name: "Editar diseño" })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Idioma" })).toBeTruthy();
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
