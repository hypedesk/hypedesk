// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Undo/redo of layout edits (#374), through the whole app.
import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { edit, flush, savedLayout as layout, setupApp as setup } from "../../support/panel.tsx";

const removeClock = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Remove Clock" }));
  await flush();
};
const key = (init: KeyboardEventInit) => {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => {
    dispatchEvent(e);
  });
  return e;
};
const ctrlZ = { key: "z", code: "KeyZ", ctrlKey: true };
const redoKeys = { key: "Z", code: "KeyZ", metaKey: true, shiftKey: true };

test("removing a widget shows an Undo toast that brings it back with its settings", async () => {
  const { current } = await setup();
  edit();
  await removeClock();
  expect(current().widgets["clock-1"]).toBeUndefined();
  const toast = screen.getByText("Removed Clock").closest("[role=status]") as HTMLElement;
  expect(toast).not.toBeNull();
  fireEvent.click(within(toast).getByRole("button", { name: "Undo" }));
  await flush();
  expect(current()).toEqual(layout);
  expect(screen.getByRole("button", { name: "Remove Clock" })).toBeTruthy();
  expect(screen.queryByText("Removed Clock")).toBeNull();
});

test("Ctrl+Z undoes and Cmd+Shift+Z redoes in edit mode, from the edit bar too", async () => {
  const { current } = await setup();
  edit();
  const undoButton = () =>
    screen.getAllByRole("button", { name: "Undo" }).find((b) => b.closest(".hd-edit-bar"));
  expect((undoButton() as HTMLButtonElement).disabled).toBe(true);
  await removeClock();
  const removed = current();
  expect(key(ctrlZ).defaultPrevented).toBe(true);
  await flush();
  expect(current()).toEqual(layout);
  expect(key(redoKeys).defaultPrevented).toBe(true);
  await flush();
  expect(current()).toEqual(removed);
  fireEvent.click(undoButton() as HTMLButtonElement);
  await flush();
  expect(current()).toEqual(layout);
  // Nothing left to undo.
  expect((undoButton() as HTMLButtonElement).disabled).toBe(true);
});

test("outside edit mode the undo keys stay with the browser, and leaving edit mode ends the session", async () => {
  const { current } = await setup();
  edit();
  await removeClock();
  const removed = current();
  // Done.
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(key(ctrlZ).defaultPrevented).toBe(false);
  await flush();
  expect(current()).toEqual(removed);
  edit();
  expect(key(ctrlZ).defaultPrevented).toBe(true);
  await flush();
  expect(current()).toEqual(removed);
});

test("a move from the keyboard Move menu (#381) is undone like a drag", async () => {
  const { current } = await setup();
  edit();
  fireEvent.click(screen.getByRole("button", { name: "Actions for Clock" }));
  fireEvent.click(screen.getByRole("button", { name: "Quick notes" }));
  await flush();
  expect(current().contexts.desktop?.root).toMatchObject({ tabs: ["notes-1", "clock-1"] });
  expect(key(ctrlZ).defaultPrevented).toBe(true);
  await flush();
  expect(current()).toEqual(layout);
  expect(screen.getAllByRole("button", { name: /^Actions for / })).toHaveLength(2);
});

test("adding a widget (#379) shows an Added toast whose Undo removes it", async () => {
  const { current } = await setup();
  edit();
  fireEvent.click(screen.getByRole("button", { name: "Add widget" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Clock" }));
  await flush();
  expect(current().widgets["clock-2"]).toBeDefined();
  expect(JSON.stringify(current().contexts.desktop)).toContain('"clock-2"');
  const toast = screen.getByText("Added Clock").closest("[role=status]") as HTMLElement;
  expect(toast).not.toBeNull();
  fireEvent.click(within(toast).getByRole("button", { name: "Undo" }));
  await flush();
  expect(current()).toEqual(layout);
  expect(screen.getAllByRole("button", { name: "Remove Clock" })).toHaveLength(1);
  expect(screen.queryByText("Added Clock")).toBeNull();
});

test("removing every widget saves an empty layout; the empty grid's Add widget opens the catalog and fills it (#385)", async () => {
  const { current } = await setup();
  edit();
  await removeClock();
  fireEvent.click(screen.getByRole("button", { name: "Remove Quick notes" }));
  await flush();
  expect(current().contexts.desktop?.root).toEqual({ tabs: [] });
  expect(current().widgets).toEqual({});
  // Locked, the empty grid still offers the catalog, which takes the keyboard focus.
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Add widget" }));
  await act(() => new Promise(requestAnimationFrame));
  const catalog = screen.getByRole("complementary", { name: "Add widget" });
  expect(document.activeElement).toBe(within(catalog).getByRole("searchbox"));
  fireEvent.click(within(catalog).getByRole("button", { name: "Add Clock" }));
  await flush();
  expect(Object.values(current().widgets).map((w) => w.widget)).toEqual(["core.clock"]);
});
