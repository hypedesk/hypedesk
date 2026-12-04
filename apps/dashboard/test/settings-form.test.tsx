// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { defineWidget } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { setLanguage } from "../src/i18n.ts";
import { SettingsForm } from "../src/SettingsForm.tsx";

afterEach(() => {
  act(() => setLanguage("en"));
  document.body.replaceChildren();
});

const chat = defineWidget({
  id: "test.chat",
  name: "Chat",
  description: "",
  icon: "chat",
  category: "chat",
  settingsSchema: z.object({
    label: z.string().max(5).describe("Shown above the list"),
    maxMessages: z.number().int().min(1).meta({ title: "Max messages" }),
    showTimestamps: z.boolean(),
    density: z.enum(["compact", "comfortable"]),
    platforms: z.array(z.enum(["twitch", "kick", "tiktok"])),
    mutedWords: z.array(z.string()),
    colors: z.object({ mention: z.string() }),
  }),
  defaultSettings: {
    label: "Chat",
    maxMessages: 200,
    showTimestamps: false,
    density: "compact",
    platforms: ["twitch", "kick", "tiktok"],
    mutedWords: [],
    colors: { mention: "accent" },
  },
  component: () => null,
});

const setup = (stored: Record<string, unknown> = { label: "Hi" }) => {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  render(
    <SettingsForm def={chat} title="Chat" stored={stored} onSave={onSave} onCancel={onCancel} />,
  );
  return { onSave, onCancel };
};

test("generates one labelled field per supported property, from stored settings over defaults", () => {
  setup();
  expect(screen.getByRole("textbox", { name: "label" })).toHaveProperty("value", "Hi");
  expect(screen.getByText("Shown above the list")).toBeTruthy();
  expect(screen.getByRole("spinbutton", { name: "Max messages" })).toHaveProperty("value", "200");
  expect(screen.getByRole("checkbox", { name: "showTimestamps" })).toHaveProperty("checked", false);
  expect(screen.getByRole("combobox", { name: "density" })).toHaveProperty("value", "compact");
  expect(screen.getByRole("group", { name: "platforms" })).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "kick" })).toHaveProperty("checked", true);
  expect(screen.getByRole("textbox", { name: "mutedWords" })).toBeTruthy();
  expect(screen.getByText(/colors: not editable here/)).toBeTruthy();
});

test("focus moves to the first field when the form opens", () => {
  setup();
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "label" }));
});

test("saves the parsed settings", () => {
  const { onSave } = setup();
  fireEvent.change(screen.getByRole("spinbutton", { name: "Max messages" }), {
    target: { value: "50" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: "showTimestamps" }));
  fireEvent.change(screen.getByRole("combobox", { name: "density" }), {
    target: { value: "comfortable" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: "tiktok" }));
  fireEvent.change(screen.getByRole("textbox", { name: "mutedWords" }), {
    target: { value: "spam\n\n  scam " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onSave).toHaveBeenCalledWith({
    label: "Hi",
    maxMessages: 50,
    showTimestamps: true,
    density: "comfortable",
    platforms: ["twitch", "kick"],
    mutedWords: ["spam", "scam"],
    colors: { mention: "accent" },
  });
});

test("shows zod errors inline, refuses to save and focuses the first invalid field", () => {
  const { onSave } = setup();
  const label = screen.getByRole("textbox", { name: "label" });
  const max = screen.getByRole("spinbutton", { name: "Max messages" });
  fireEvent.change(label, { target: { value: "far too long" } });
  fireEvent.change(max, { target: { value: "" } });
  expect(label.getAttribute("aria-invalid")).toBe("true");
  const error = document.getElementById(
    label.getAttribute("aria-describedby")?.split(" ").at(-1) ?? "",
  );
  expect(error?.textContent).toMatch(/5/);
  expect(max.getAttribute("aria-invalid")).toBe("true");
  max.focus();
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onSave).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(label);
  fireEvent.change(label, { target: { value: "ok" } });
  expect(label.getAttribute("aria-invalid")).toBeNull();
});

test("error messages follow the UI language", () => {
  act(() => setLanguage("es"));
  setup();
  const label = screen.getByRole("textbox", { name: "label" });
  fireEvent.change(label, { target: { value: "far too long" } });
  const error = document.getElementById(
    label.getAttribute("aria-describedby")?.split(" ").at(-1) ?? "",
  );
  expect(error?.textContent).toMatch(/Demasiado grande/);
  expect(screen.getByRole("button", { name: "Guardar" })).toBeTruthy();
});

test("Cancel and Escape discard", () => {
  const { onCancel, onSave } = setup();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.keyDown(screen.getByRole("textbox", { name: "label" }), { key: "Escape" });
  expect(onCancel).toHaveBeenCalledTimes(2);
  expect(onSave).not.toHaveBeenCalled();
});
