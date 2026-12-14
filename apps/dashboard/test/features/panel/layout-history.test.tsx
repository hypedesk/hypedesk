// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Undo/redo of layout edits (#374), through the whole app.
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "../../../src/app/App.tsx";
import type { Layout } from "../../../src/features/panel/layouts/layout.ts";
import { createLayoutStore } from "../../../src/features/panel/layouts/store.ts";
import { fakeCore } from "../../support/fake-core.ts";
import { fakeThemes } from "../../support/fake-themes.ts";

const layout: Layout = {
  name: "Saved",
  widgets: {
    "clock-1": { widget: "core.clock", settings: { format: "12h", seconds: true } },
    "notes-1": { widget: "core.quick-notes", settings: {} },
  },
  contexts: {
    desktop: {
      root: {
        split: "row",
        children: [
          { size: 0.5, tabs: ["clock-1"] },
          { size: 0.5, tabs: ["notes-1"] },
        ],
      },
    },
  },
};

const flush = () => act(async () => {});

async function setup() {
  const core = fakeCore([]);
  const store = createLayoutStore({ preset: layout });
  render(
    <App
      host={core.host}
      coreAddress="127.0.0.1:4848"
      themes={fakeThemes().themes}
      layouts={store}
    />,
  );
  await flush();
  const current = () => {
    const s = store.get();
    return s.layouts[s.active] as Layout;
  };
  return { current };
}

const edit = () => fireEvent.click(screen.getByRole("button", { name: "Edit layout" }));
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

test("the shortcut help lists undo and redo", async () => {
  await setup();
  fireEvent.keyDown(window, { key: "?", code: "Slash", shiftKey: true });
  const help = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
  expect(help.textContent).toContain("Undo the last layout change");
  expect(help.textContent).toContain("Redo the layout change");
  const keys = [...help.querySelectorAll("kbd")].map((k) => k.textContent);
  expect(keys).toContain("Ctrl/⌘+Z");
  expect(keys).toContain("Ctrl/⌘+Shift+Z");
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

test("removing every widget saves an empty layout with a watermark, undoable; its Add widget opens the catalog (#385)", async () => {
  const { current } = await setup();
  edit();
  await removeClock();
  fireEvent.click(screen.getByRole("button", { name: "Remove Quick notes" }));
  await flush();
  expect(current().contexts.desktop.root).toEqual({ tabs: [] });
  expect(current().widgets).toEqual({});
  expect(screen.getByText("No widgets")).toBeTruthy();
  // Undo brings the last widget back, in place of the watermark.
  expect(key(ctrlZ).defaultPrevented).toBe(true);
  await flush();
  expect(screen.queryByText("No widgets")).toBeNull();
  expect(key(redoKeys).defaultPrevented).toBe(true);
  await flush();
  // Locked, the watermark still offers the catalog, which takes the keyboard focus.
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await flush();
  const add = within(
    screen.getByText("No widgets").closest(".hd-empty-layout") as HTMLElement,
  ).getByRole("button", { name: "Add widget" });
  fireEvent.click(add);
  await act(() => new Promise(requestAnimationFrame));
  const catalog = screen.getByRole("complementary", { name: "Add widget" });
  expect(document.activeElement).toBe(within(catalog).getByRole("searchbox"));
  // Adding from the catalog fills the empty grid and is saved.
  fireEvent.click(within(catalog).getByRole("button", { name: "Add Clock" }));
  await flush();
  expect(screen.queryByText("No widgets")).toBeNull();
  expect(Object.values(current().widgets).map((w) => w.widget)).toEqual(["core.clock"]);
});
