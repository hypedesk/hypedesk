// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { App } from "../../src/app/App.tsx";
import { comboOf, createShortcuts } from "../../src/app/shortcuts.ts";
import { gaming } from "../../src/features/panel/layouts/presets.ts";
import { createLayoutStore } from "../../src/features/panel/layouts/store.ts";
import { useChatStore } from "../../src/features/panel/widgets/chat/store.ts";
import { message } from "../features/panel/widgets/chat/messages.ts";
import { fakeCore } from "../support/fake-core.ts";
import { fakeThemes } from "../support/fake-themes.ts";
import { settle } from "../support/helpers.ts";

beforeEach(() => useChatStore.getState().clear());

const key = (init: KeyboardEventInit, target: EventTarget = window) => {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};

test("combos ignore what Alt does to the key and what Shift does to punctuation", () => {
  const combo = (init: KeyboardEventInit) => comboOf(new KeyboardEvent("keydown", init));
  expect(combo({ key: "¡", code: "Digit1", altKey: true })).toBe("Alt+1");
  expect(combo({ key: "e", code: "KeyE" })).toBe("E");
  expect(combo({ key: "B", code: "KeyB", shiftKey: true })).toBe("Shift+B");
  // "?" is Shift+/ on a US layout; "/" is Shift+7 on a Spanish one.
  expect(combo({ key: "?", code: "Slash", shiftKey: true })).toBe("?");
  expect(combo({ key: "/", code: "Digit7", shiftKey: true, ctrlKey: true })).toBe("Ctrl+/");
  expect(combo({ key: "Escape", code: "Escape" })).toBe("Escape");
});

test("the registry runs the action bound to the combo and claims the key", () => {
  const run = vi.fn();
  const other = vi.fn();
  const shortcuts = createShortcuts([
    { id: "a", keys: ["E"], run },
    { id: "b", keys: ["Alt+1", "Alt+2"], run: other },
  ]);
  addEventListener("keydown", shortcuts.handle);
  try {
    expect(key({ key: "e", code: "KeyE" }).defaultPrevented).toBe(true);
    expect(run).toHaveBeenCalledOnce();
    key({ key: "™", code: "Digit2", altKey: true });
    expect(other).toHaveBeenCalledWith("Alt+2");
    // Unbound keys stay with the browser.
    expect(key({ key: "r", code: "KeyR", ctrlKey: true }).defaultPrevented).toBe(false);
  } finally {
    removeEventListener("keydown", shortcuts.handle);
  }
});

test("an action can decline the key, leaving it to the browser", () => {
  const shortcuts = createShortcuts([{ id: "a", keys: ["E"], run: () => false }]);
  addEventListener("keydown", shortcuts.handle);
  try {
    expect(key({ key: "e", code: "KeyE" }).defaultPrevented).toBe(false);
  } finally {
    removeEventListener("keydown", shortcuts.handle);
  }
});

test("while typing only Escape reaches the shortcuts", () => {
  const typed = vi.fn();
  const onEscape = vi.fn();
  const shortcuts = createShortcuts([
    { id: "a", keys: ["E", "Alt+1"], run: typed },
    { id: "esc", keys: ["Escape"], run: onEscape },
  ]);
  addEventListener("keydown", shortcuts.handle);
  const fields = [
    document.createElement("input"),
    document.createElement("textarea"),
    document.createElement("select"),
  ];
  try {
    for (const field of fields) {
      document.body.append(field);
      key({ key: "e", code: "KeyE" }, field);
      key({ key: "¡", code: "Digit1", altKey: true }, field);
      key({ key: "Escape", code: "Escape" }, field);
    }
    expect(typed).not.toHaveBeenCalled();
    expect(onEscape).toHaveBeenCalledTimes(3);
  } finally {
    for (const field of fields) field.remove();
    removeEventListener("keydown", shortcuts.handle);
  }
});

// What the browser (Edge/WebView2) must keep: reload, close, new tab, find, devtools…
const BROWSER = ["Ctrl+R", "Ctrl+Shift+R", "F5", "Ctrl+W", "Ctrl+T", "Ctrl+N", "Ctrl+L"];
const RESERVED = [...BROWSER, "Ctrl+F", "Ctrl+P", "Ctrl+Tab", "F11", "F12", "Ctrl+Shift+I"];

function setup(sources: unknown[] = []) {
  const core = fakeCore(sources);
  render(
    <App
      host={core.host}
      coreAddress="127.0.0.1:4848"
      themes={fakeThemes().themes}
      layouts={createLayoutStore({ preset: gaming })}
    />,
  );
  return core;
}

test("the help overlay lists every shortcut and none takes a browser essential", () => {
  setup();
  fireEvent.keyDown(window, { key: "?", code: "Slash", shiftKey: true });
  const help = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
  for (const name of [
    "Switch layout",
    "Toggle edit mode",
    "Open the widget catalog",
    "Open settings",
    "Focus the message box",
    "Delete the selected message",
    "Time out the selected user (10 min)",
    "Ban the selected user",
    "Show keyboard shortcuts",
    "Move the active widget (edit mode)",
  ])
    expect(help.textContent).toContain(name);
  const keys = [...help.querySelectorAll("kbd")].map((k) => k.textContent);
  expect(keys).toContain("Alt+1…9");
  expect(keys).toContain("Alt+Shift+←↑→↓");
  for (const k of RESERVED) expect(keys).not.toContain(k);
  fireEvent.keyDown(window, { key: "Escape", code: "Escape" });
  expect(screen.queryByRole("dialog", { name: "Keyboard shortcuts" })).toBeNull();
  fireEvent.keyDown(window, { key: "/", code: "Slash", ctrlKey: true });
  expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeTruthy();
});

test("the help overlay keeps focus inside (#475)", () => {
  setup();
  fireEvent.keyDown(window, { key: "?", code: "Slash", shiftKey: true });
  const close = screen.getByRole("button", { name: "Close" });
  expect(document.activeElement).toBe(close);
  // The × is its only control: Tab and Shift+Tab stay on it.
  expect(fireEvent.keyDown(close, { key: "Tab" })).toBe(false);
  expect(fireEvent.keyDown(close, { key: "Tab", shiftKey: true })).toBe(false);
  expect(document.activeElement).toBe(close);
});

test("E toggles edit mode, A opens the catalog and Ctrl+, the settings", () => {
  setup();
  const bar = () => screen.queryByRole("group", { name: "Layout editing" });
  fireEvent.keyDown(window, { key: "e", code: "KeyE" });
  expect(bar()).not.toBeNull();
  fireEvent.keyDown(window, { key: "e", code: "KeyE" });
  expect(bar()).toBeNull();
  fireEvent.keyDown(window, { key: "a", code: "KeyA" });
  expect(screen.getByRole("searchbox", { name: "Search widgets" })).toBeTruthy();
  fireEvent.keyDown(window, { key: ",", code: "Comma", ctrlKey: true });
  expect(screen.getByRole("region", { name: "Settings" })).toBeTruthy();
});

test("typing in a field does not trigger shortcuts", () => {
  setup();
  fireEvent.keyDown(window, { key: ",", code: "Comma", ctrlKey: true });
  const language = screen.getByRole("combobox", { name: "Language" });
  fireEvent.keyDown(language, { key: "e", code: "KeyE" });
  // E would open Panel in edit mode.
  expect(location.pathname).toBe("/settings");
});

const twitch = (caps: Record<string, boolean>, unsupported?: object) => ({
  id: "twitch:streamerbot",
  platform: "twitch",
  kind: "streamerbot",
  status: "connected",
  capabilities: { deleteMessage: false, timeout: false, ban: false, ...caps },
  ...(unsupported ? { unsupported } : {}),
});

test("moderation shortcuts act on the selected message where the platform allows it", async () => {
  const core = setup([twitch({ deleteMessage: true, timeout: true, ban: true })]);
  await core.open();
  act(() => useChatStore.getState().selectMessage(message(3)));
  // Backspace is pressed by reflex after a field loses focus: it must not delete anything.
  fireEvent.keyDown(window, { key: "Backspace", code: "Backspace" });
  fireEvent.keyDown(window, { key: "Delete", code: "Delete" });
  fireEvent.keyDown(window, { key: "t", code: "KeyT" });
  // A ban asks for the combo twice.
  const ban = () => fireEvent.keyDown(window, { key: "B", code: "KeyB", shiftKey: true });
  ban();
  expect(screen.getByText("Press Shift+B again to ban User3.")).toBeTruthy();
  ban();
  await act(() => new Promise((r) => setTimeout(r, 0)));
  expect(core.requests.filter((r) => r.startsWith("POST"))).toEqual([
    "POST /api/actions/twitch/delete",
    "POST /api/actions/twitch/timeout",
    "POST /api/actions/twitch/ban",
  ]);
});

test("a disabled moderation shortcut does nothing and says why", async () => {
  const core = setup([twitch({ deleteMessage: true })]);
  await core.open();
  fireEvent.keyDown(window, { key: "Delete", code: "Delete" });
  expect(screen.getByText("Select a message in the chat first.").getAttribute("role")).toBe(
    "status",
  );
  act(() => useChatStore.getState().selectMessage(message(3)));
  fireEvent.keyDown(window, { key: "B", code: "KeyB", shiftKey: true });
  expect(screen.getByText("Ban: No connected source for this platform can do this.")).toBeTruthy();
  expect(core.requests.filter((r) => r.startsWith("POST"))).toEqual([]);
});

// #516: a ban, a timeout or a clip marker must be deliberate.
const posts = (core: ReturnType<typeof setup>) => core.requests.filter((r) => r.startsWith("POST"));
const shiftB = (init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(window, { key: "B", code: "KeyB", shiftKey: true, ...init });
const allowed = [twitch({ deleteMessage: true, timeout: true, ban: true })];

test("holding Shift+B does not confirm the ban (#516)", async () => {
  const core = setup(allowed);
  await core.open();
  act(() => useChatStore.getState().selectMessage(message(3)));
  shiftB();
  shiftB({ repeat: true });
  await settle();
  expect(posts(core)).toEqual([]);
  // Releasing and pressing Shift again before B keeps the ban armed.
  fireEvent.keyDown(window, { key: "Shift", code: "ShiftLeft", shiftKey: true });
  shiftB();
  await settle();
  expect(posts(core)).toEqual(["POST /api/actions/twitch/ban"]);
});

test("a held key repeats only undo, redo and moving a panel (#516)", () => {
  const run = vi.fn();
  const repeating = vi.fn();
  const shortcuts = createShortcuts([
    { id: "a", keys: ["T"], run },
    { id: "b", keys: ["Ctrl+Z"], run: repeating, repeat: true },
  ]);
  addEventListener("keydown", shortcuts.handle);
  try {
    key({ key: "t", code: "KeyT", repeat: true });
    key({ key: "z", code: "KeyZ", ctrlKey: true, repeat: true });
    expect(run).not.toHaveBeenCalled();
    expect(repeating).toHaveBeenCalledOnce();
  } finally {
    removeEventListener("keydown", shortcuts.handle);
  }
});

test("moderation and the clip marker do nothing outside Panel or with a dialog open (#516)", async () => {
  const core = setup(allowed);
  await core.open();
  act(() => useChatStore.getState().selectMessage(message(3)));
  const press = () => {
    fireEvent.keyDown(window, { key: "t", code: "KeyT" });
    fireEvent.keyDown(window, { key: "Delete", code: "Delete" });
    fireEvent.keyDown(window, { key: "m", code: "KeyM" });
  };
  fireEvent.keyDown(window, { key: "?", code: "Slash", shiftKey: true });
  press();
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.keyDown(window, { key: ",", code: "Comma", ctrlKey: true });
  press();
  await settle();
  expect(posts(core)).toEqual([]);
});

test("an armed ban lapses after a few seconds and when Panel is left (#516)", async () => {
  const core = setup(allowed);
  await core.open();
  act(() => useChatStore.getState().selectMessage(message(3)));
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    shiftB();
    act(() => vi.advanceTimersByTime(6000));
    shiftB();
    // Armed again, not banned.
    expect(posts(core)).toEqual([]);
    fireEvent.keyDown(window, { key: ",", code: "Comma", ctrlKey: true });
    fireEvent.keyDown(window, { key: "1", code: "Digit1", ctrlKey: true });
    shiftB();
    expect(posts(core)).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

test("removing the widget being edited closes its settings form (#516)", async () => {
  const clock = { widget: "core.clock", settings: {} };
  const notes = { widget: "core.quick-notes", settings: {} };
  const preset = {
    name: "S",
    widgets: { "clock-1": clock, "notes-1": notes },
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
  } as never;
  const core = fakeCore([]);
  render(
    <App
      host={core.host}
      coreAddress="x"
      themes={fakeThemes().themes}
      layouts={createLayoutStore({ preset })}
    />,
  );
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit layout" }));
  fireEvent.click(screen.getByRole("button", { name: "Actions for Clock" }));
  fireEvent.click(screen.getByRole("button", { name: /^Widget settings|^Settings$/ }));
  await settle();
  expect(document.querySelector(".hd-side-panel h2")?.textContent).toMatch(/Clock/);
  fireEvent.click(screen.getByRole("button", { name: "Remove Clock" }));
  await act(() => new Promise((r) => setTimeout(r, 20)));
  expect(document.querySelector(".hd-side-panel")).toBeNull();
});
