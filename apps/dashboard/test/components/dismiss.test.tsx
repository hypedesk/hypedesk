// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Escape and focus return for every overlay surface (#342).
import { createWidgetRegistry, defineWidget } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { App } from "../../src/app/App.tsx";
import { Onboarding } from "../../src/app/onboarding/Onboarding.tsx";
import { createShortcuts } from "../../src/app/shortcuts.ts";
import { useDismiss } from "../../src/components/dismiss.ts";
import { AddWidgetPanel } from "../../src/features/panel/AddWidgetPanel.tsx";
import { gaming } from "../../src/features/panel/layouts/presets.ts";
import { createLayoutStore } from "../../src/features/panel/layouts/store.ts";
import { SettingsForm } from "../../src/features/panel/WidgetSettingsForm.tsx";
import { fakeCore } from "../support/fake-core.ts";
import { fakeThemes } from "../support/fake-themes.ts";
import { settle } from "../support/helpers.ts";

afterEach(() => history.replaceState(null, "", "/"));

const pressEscape = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

/** An "Open" button that shows `surface` until it calls its `close`. */
function Opener({ surface }: { surface: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && surface(() => setOpen(false))}
    </>
  );
}
/** Clicks the last "Open" button with focus on it, as a keyboard user would. */
const openFrom = () => {
  const button = screen.getAllByRole("button", { name: "Open" }).at(-1) as HTMLElement;
  button.focus();
  fireEvent.click(button);
  return button;
};

function Surface({ name, onClose }: { name: string; onClose(): void }) {
  useDismiss(onClose);
  return (
    <div role="dialog" aria-label={name}>
      <button type="button">{`Inside ${name}`}</button>
    </div>
  );
}

test("Escape closes only the innermost surface, and focus goes back to each opener", () => {
  render(
    <Opener
      surface={(close) => (
        <>
          <Surface name="outer" onClose={close} />
          <Opener surface={(closeInner) => <Surface name="inner" onClose={closeInner} />} />
        </>
      )}
    />,
  );
  const outerOpener = openFrom();
  const innerOpener = openFrom();
  screen.getByRole("button", { name: "Inside inner" }).focus();
  pressEscape();
  expect(screen.queryByRole("dialog", { name: "inner" })).toBeNull();
  expect(screen.getByRole("dialog", { name: "outer" })).toBeTruthy();
  expect(document.activeElement).toBe(innerOpener);
  pressEscape();
  expect(screen.queryByRole("dialog", { name: "outer" })).toBeNull();
  expect(document.activeElement).toBe(outerOpener);
});

const handled = vi.fn();
/** A field that handles Escape itself, like the layout rename box. */
function OwnEscape() {
  useDismiss(handled);
  return <input aria-label="field" onKeyDown={(e) => e.key === "Escape" && e.preventDefault()} />;
}

test("an Escape something inside already handled does not close the surface", () => {
  render(<OwnEscape />);
  screen.getByRole("textbox").focus();
  pressEscape();
  expect(handled).not.toHaveBeenCalled();
});

const chat = defineWidget({
  id: "test.chat",
  name: "Chat",
  description: "",
  icon: "chat",
  category: "chat",
  settingsSchema: z.object({ label: z.string() }),
  defaultSettings: { label: "Chat" },
  component: () => null,
});

test("widget settings: focus moves to the first field; Escape closes it from anywhere", () => {
  render(
    <Opener
      surface={(close) => (
        <SettingsForm def={chat} title="Chat" stored={{}} onCancel={close} onSave={close} />
      )}
    />,
  );
  const opener = openFrom();
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "label" }));
  // Focus outside the form (the listener used to sit on the <form>).
  (document.activeElement as HTMLElement).blur();
  pressEscape();
  expect(screen.queryByRole("textbox", { name: "label" })).toBeNull();
  expect(document.activeElement).toBe(opener);
});

test("dock catalog: Escape closes it and focus goes back", () => {
  render(
    <Opener
      surface={(close) => <AddWidgetPanel widgets={[chat]} onAdd={close} onClose={close} />}
    />,
  );
  const opener = openFrom();
  screen.getByRole("searchbox").focus();
  pressEscape();
  expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
  expect(document.activeElement).toBe(opener);
});

test("layout manager: Escape goes back to the dashboard, focus on the layout switcher", () => {
  render(
    <App
      host={fakeCore().host}
      coreAddress="127.0.0.1:4848"
      themes={fakeThemes().themes}
      layouts={createLayoutStore({ preset: gaming })}
      widgets={createWidgetRegistry()}
    />,
  );
  const switcher = () => screen.getByRole("combobox", { name: "Layout" });
  switcher().focus();
  fireEvent.change(switcher(), { target: { value: "manage" } });
  expect(screen.getByRole("navigation", { name: "My layouts" })).toBeTruthy();
  pressEscape();
  expect(screen.queryByRole("navigation", { name: "My layouts" })).toBeNull();
  expect(document.activeElement).toBe(switcher());
});

test("layout manager: Escape in the rename field cancels the rename only", () => {
  render(
    <App
      host={fakeCore().host}
      coreAddress="127.0.0.1:4848"
      themes={fakeThemes().themes}
      layouts={createLayoutStore({ preset: gaming })}
      widgets={createWidgetRegistry()}
    />,
  );
  fireEvent.change(screen.getByRole("combobox", { name: "Layout" }), {
    target: { value: "manage" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Gaming actions" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
  pressEscape();
  expect(screen.queryByRole("textbox", { name: "Layout name" })).toBeNull();
  expect(screen.getByRole("navigation", { name: "My layouts" })).toBeTruthy();
});

async function wizard() {
  const onSkip = vi.fn();
  const fetch = (async (url: string, init?: RequestInit) =>
    init?.method || new URL(url).pathname !== "/api/config"
      ? new Response(null, { status: 204 })
      : Response.json({ secrets: { status: {} } })) as typeof globalThis.fetch;
  render(
    <Onboarding
      registry={createWidgetRegistry()}
      themes={fakeThemes().themes}
      base="http://127.0.0.1:4848"
      fetch={fetch}
      onFinish={vi.fn()}
      onSkip={onSkip}
    />,
  );
  await settle();
  return { onSkip, dialog: screen.getByRole("dialog", { name: "Initial setup" }) };
}

test("wizard: Escape asks to leave setup; Escape again or Keep going stays, Leave skips", async () => {
  const { onSkip } = await wizard();
  pressEscape();
  expect(screen.getByRole("alertdialog", { name: "Leave setup?" })).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep going" }));
  pressEscape();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2 }));
  pressEscape();
  fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  pressEscape();
  fireEvent.click(screen.getByRole("button", { name: "Leave" }));
  await act(settle);
  expect(onSkip).toHaveBeenCalled();
});

test("wizard: Tab and Shift+Tab wrap inside the dialog", async () => {
  const { dialog } = await wizard();
  const focusable = [
    ...dialog.querySelectorAll<HTMLElement>("button:not(:disabled), select, input, [href]"),
  ];
  const first = focusable[0] as HTMLElement;
  const last = focusable.at(-1) as HTMLElement;
  last.focus();
  fireEvent.keyDown(last, { key: "Tab" });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(last);
});

test("shortcuts skip a key a surface already handled (the app's Escape would blur the opener)", () => {
  const run = vi.fn();
  const shortcuts = createShortcuts([{ id: "close", keys: ["Escape"], run }]);
  const e = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
  e.preventDefault();
  shortcuts.handle(e);
  expect(run).not.toHaveBeenCalled();
});
