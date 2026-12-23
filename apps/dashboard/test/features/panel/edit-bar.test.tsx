// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// The edit bar (#375): hint, Add widget, Undo, Discard and Done; Escape leaves edit mode.
import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { edit, flush, savedLayout as layout, setupApp as setup } from "../../support/panel.tsx";

const bar = () => screen.queryByRole("group", { name: "Layout editing" });
const inBar = (name: string) =>
  within(bar() as HTMLElement).getByRole("button", { name }) as HTMLButtonElement;
const pressEscape = () => {
  const e = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  act(() => {
    (document.activeElement ?? document.body).dispatchEvent(e);
  });
};

test("edit mode shows the bar with its actions, hides the top bar, and does not open the catalog", async () => {
  await setup();
  expect(bar()).toBeNull();
  edit();
  for (const name of ["Add widget", "Undo", "Discard", "Done"]) expect(inBar(name)).toBeTruthy();
  // The grid keeps its size: no catalog column until asked for.
  expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
  // The bar covers the top bar, which leaves the accessibility tree and the tab order meanwhile.
  expect(screen.queryByRole("banner")).toBeNull();
  // Focus follows the toggle that just went away.
  expect(document.activeElement).toBe(inBar("Done"));
  fireEvent.click(inBar("Done"));
  expect(bar()).toBeNull();
  expect(screen.getByRole("banner")).toBeTruthy();
});

test("Discard restores the layout from when edit mode started and leaves edit mode", async () => {
  const { current } = await setup();
  edit();
  expect(inBar("Discard").disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Remove Clock" }));
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Actions for Quick notes" }));
  fireEvent.click(screen.getByRole("button", { name: "Float" }));
  await flush();
  expect(current()).not.toEqual(layout);
  fireEvent.click(inBar("Discard"));
  await flush();
  expect(current()).toEqual(layout);
  expect(bar()).toBeNull();
  expect(screen.getByRole("button", { name: "Edit layout" })).toBeTruthy();
});

test("Escape is Done: it keeps the changes and leaves edit mode", async () => {
  const { current } = await setup();
  edit();
  fireEvent.click(screen.getByRole("button", { name: "Remove Clock" }));
  await flush();
  const changed = current();
  expect(bar()).not.toBeNull();
  pressEscape();
  await flush();
  expect(bar()).toBeNull();
  expect(current()).toEqual(changed);
});

test("Escape closes an open overlay first, then leaves edit mode", async () => {
  await setup();
  edit();
  // The catalog.
  fireEvent.click(inBar("Add widget"));
  pressEscape();
  expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
  expect(bar()).not.toBeNull();
  // The keyboard Move menu (#381).
  fireEvent.click(screen.getByRole("button", { name: "Actions for Clock" }));
  expect(screen.getByRole("button", { name: "Quick notes" })).toBeTruthy();
  pressEscape();
  expect(screen.queryByRole("button", { name: "Quick notes" })).toBeNull();
  expect(bar()).not.toBeNull();
  // The shortcut help.
  fireEvent.keyDown(window, { key: "?", code: "Slash", shiftKey: true });
  pressEscape();
  expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
  expect(bar()).not.toBeNull();
  pressEscape();
  expect(bar()).toBeNull();
});
