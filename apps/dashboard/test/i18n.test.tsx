// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { App } from "../src/App.tsx";
import { i18n, initialLanguage, setLanguage } from "../src/i18n.ts";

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
  render(<App />);
  expect(screen.getByRole("button", { name: "Edit layout" })).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Language" }), {
    target: { value: "es" },
  });
  expect(screen.getByRole("button", { name: "Editar diseño" })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Idioma" })).toBeTruthy();
  expect(localStorage.getItem("hypedesk.language")).toBe("es");
  expect(document.documentElement.lang).toBe("es");
});
