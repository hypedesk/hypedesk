// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import "../../../src/lib/i18n.ts";
import { GlobalShortcuts } from "../../../src/features/settings/GlobalShortcuts.tsx";
import { recordingFetch, settle, withCore } from "../../support/helpers.ts";

type Keys = Record<string, string>;

/** A core whose desktop app registers everything except `taken`. */
async function mount(keys: Keys, { running = true, taken = "" } = {}) {
  const state = { keys };
  const api = recordingFetch(({ method, body }) => {
    if (method === "PUT") {
      state.keys = body;
      return undefined;
    }
    const split = (want: boolean) =>
      Object.fromEntries(Object.entries(state.keys).filter(([, k]) => (k === taken) === want));
    return Response.json({
      keys: state.keys,
      ...(running && { app: { registered: split(false), failed: split(true) } }),
    });
  });
  render(<GlobalShortcuts />, withCore(api.fetch, "http://core"));
  await settle();
  return { saved: () => api.calls.filter((c) => c.method === "PUT").map((c) => c.body) };
}
const button = (name: RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const press = async (el: HTMLElement, init: KeyboardEventInit) => {
  // Returns false when the page took the key, so the app's own shortcuts leave it alone.
  const free = fireEvent.keyDown(el, init);
  await settle();
  return !free;
};

test("pressing the keys saves the shortcut, and it can be changed and removed", async () => {
  const { saved } = await mount({ clipMarker: "F13" });
  const set = button(/^Set the shortcut for: Skip/);
  act(() => set.focus());
  fireEvent.click(set);
  await press(set, { key: "Control", code: "ControlLeft", ctrlKey: true });
  expect(await press(set, { key: "s", code: "KeyS", ctrlKey: true, altKey: true })).toBe(true);
  expect(saved()).toEqual([{ clipMarker: "F13", skipAlert: "Ctrl+Alt+S" }]);
  expect(button(/^Change the shortcut for: Skip.*Ctrl\+Alt\+S/)).toBeTruthy();
  expect(screen.getAllByText("Active")).toHaveLength(2);

  fireEvent.click(button(/^Remove the shortcut for: Add a clip marker/));
  await settle();
  expect(saved().at(-1)).toEqual({ skipAlert: "Ctrl+Alt+S" });
});

test.each([
  ["an everyday key", { key: "w", code: "KeyW" }],
  ["copy", { key: "c", code: "KeyC", ctrlKey: true }],
  ["@ on a Spanish keyboard", { key: "@", code: "KeyQ", ctrlKey: true, altKey: true }],
  ["another action's", { key: "F13", code: "F13" }],
])("refuses %s and says why, then Escape cancels", async (_name, keys) => {
  const { saved } = await mount({ clipMarker: "F13" });
  const set = button(/^Set the shortcut for: Skip/);
  fireEvent.click(set);
  await press(set, keys);
  expect(screen.getByRole("alert")).toBeTruthy();
  await press(set, { key: "Escape", code: "Escape" });
  // Not listening any more: the key is free again.
  expect(await press(set, { key: "s", code: "KeyS", ctrlKey: true, altKey: true })).toBe(false);
  expect(saved()).toEqual([]);
});

test("says when another program has the combination", async () => {
  await mount({ skipAlert: "Ctrl+Alt+S" }, { taken: "Ctrl+Alt+S" });
  expect(screen.getByRole("alert").textContent).toContain("Ctrl+Alt+S");
  expect(screen.queryByText("Active")).toBeNull();
});

test("without the desktop app it is unavailable, with the reason", async () => {
  await mount({}, { running: false });
  const set = button(/^Set the shortcut for: Skip/);
  expect(set.disabled).toBe(true);
  const reason = document.getElementById(set.getAttribute("aria-describedby") ?? "");
  expect(reason?.textContent).toContain("desktop app");
});
