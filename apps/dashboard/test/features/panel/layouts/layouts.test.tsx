// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { createWidgetRegistry, defineWidget } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { App } from "../../../../src/app/App.tsx";
import { gaming } from "../../../../src/features/panel/layouts/presets.ts";
import { createLayoutStore } from "../../../../src/features/panel/layouts/store.ts";
import { fakeCore } from "../../../support/fake-core.ts";
import { fakeThemes } from "../../../support/fake-themes.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

function setup() {
  const store = createLayoutStore({ preset: gaming });
  const mod = store.add({ ...gaming, name: "Mod" });
  const widgets = createWidgetRegistry();
  widgets.register(
    defineWidget({
      id: "core.activity-feed",
      name: "Activity feed",
      description: "",
      icon: "",
      category: "events",
      settingsSchema: z.object({ minAmount: z.number() }),
      defaultSettings: { minAmount: 0 },
      component: () => null,
    }),
  );
  render(
    <App
      host={fakeCore().host}
      coreAddress="127.0.0.1:4848"
      themes={fakeThemes().themes}
      layouts={store}
      widgets={widgets}
    />,
  );
  return { store, mod };
}

const switcher = () => screen.getByRole("combobox", { name: "Layout" }) as HTMLSelectElement;

test("the top bar switches layouts, and Alt+n picks the n-th one", () => {
  const { store, mod } = setup();
  expect(switcher().value).toBe("gaming");
  expect([...switcher().options].map((o) => o.text)).toEqual(["Gaming", "Mod", "Manage layouts…"]);
  fireEvent.change(switcher(), { target: { value: mod } });
  expect(store.get().active).toBe(mod);
  fireEvent.keyDown(window, { code: "Digit1", altKey: true });
  expect(store.get().active).toBe("gaming");
  fireEvent.keyDown(window, { code: "Digit9", altKey: true });
  expect(store.get().active).toBe("gaming");
});

const openManager = () => {
  fireEvent.change(switcher(), { target: { value: "manage" } });
  return screen.getByRole("navigation", { name: "My layouts" });
};

test("the manager lists layouts and renames, duplicates, exports and deletes them", () => {
  const { store, mod } = setup();
  const list = openManager();
  const rows = within(list).getAllByRole("listitem");
  expect(rows.map((r) => within(r).getByRole("heading").textContent)).toEqual(["Gaming", "Mod"]);
  expect(within(rows[0] as HTMLElement).getByText("Active")).toBeTruthy();
  const summary = within(rows[0] as HTMLElement).getByText("Desktop · OBS dock · 5 widgets");
  // Lines break only between items, never inside "5 widgets" or "OBS dock".
  expect(summary.textContent).toBe("Desktop · OBS dock · 5 widgets");

  const menu = (name: string) => {
    fireEvent.click(within(list).getByRole("button", { name: `${name} actions` }));
    return screen.getByRole("menu");
  };

  fireEvent.click(within(menu("Mod")).getByRole("menuitem", { name: "Rename" }));
  const input = within(list).getByRole("textbox", { name: "Layout name" });
  fireEvent.change(input, { target: { value: "Just Chatting" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(store.get().layouts[mod]?.name).toBe("Just Chatting");

  fireEvent.click(within(menu("Gaming")).getByRole("menuitem", { name: "Duplicate" }));
  expect(Object.values(store.get().layouts).map((l) => l.name)).toContain("Gaming (copy)");

  const created = vi.fn((_: Blob) => "blob:x");
  URL.createObjectURL = created;
  URL.revokeObjectURL = () => {};
  fireEvent.click(within(menu("Gaming")).getByRole("menuitem", { name: "Export JSON" }));
  expect(created).toHaveBeenCalledOnce();

  fireEvent.click(within(menu("Just Chatting")).getByRole("menuitem", { name: "Delete" }));
  expect(store.get().layouts[mod]).toBeDefined();
  fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Delete" }));
  expect(store.get().layouts[mod]).toBeUndefined();

  fireEvent.click(screen.getByRole("button", { name: "Back to dashboard" }));
  expect(switcher()).toBeTruthy();
});

test("Reset to preset restores the preset's contexts and keeps widget settings (#383)", async () => {
  const { store, mod } = setup();
  // Experimenting: chat alone on desktop, feed settings changed, the dock context gone.
  store.save("gaming", {
    ...gaming,
    widgets: {
      ...gaming.widgets,
      "feed-1": { widget: "core.activity-feed", settings: { minAmount: 5 } },
    },
    contexts: {
      desktop: { root: { tabs: ["chat-1", "feed-1", "gifters-1", "send-1", "user-1"] } },
    },
  });
  const list = openManager();
  const menu = (name: string) => {
    fireEvent.click(within(list).getByRole("button", { name: `${name} actions` }));
    return screen.getByRole("menu");
  };

  // Only layouts created from a preset offer it: "Mod" is a plain copy.
  expect(within(menu("Mod")).queryByRole("menuitem", { name: "Reset to preset" })).toBeNull();
  fireEvent.click(within(list).getByRole("button", { name: "Mod actions" }));

  fireEvent.click(within(menu("Gaming")).getByRole("menuitem", { name: "Reset to preset" }));
  // The confirm row: nothing changes until it is confirmed.
  const confirm = screen.getByRole("menu");
  expect(within(confirm).getByText(/Reset "Gaming" to its preset\?/)).toBeTruthy();
  expect(store.get().layouts.gaming?.contexts.dock).toBeUndefined();
  await act(async () => {
    fireEvent.click(within(confirm).getByRole("menuitem", { name: "Reset" }));
  });
  const reset = store.get().layouts.gaming;
  expect(reset?.contexts).toEqual(gaming.contexts);
  expect(reset?.widgets["feed-1"]?.settings).toEqual({ minAmount: 5 });
  expect(within(screen.getByRole("menu")).getByText("Done ✓")).toBeTruthy();
  expect(store.get().layouts[mod]).toEqual({ ...gaming, name: "Mod" });
});

test("a failed Reset to preset says so (#383)", async () => {
  const { store } = setup();
  vi.spyOn(store, "commit").mockRejectedValue(new Error("refused"));
  const list = openManager();
  fireEvent.click(within(list).getByRole("button", { name: "Gaming actions" }));
  fireEvent.click(
    within(screen.getByRole("menu")).getByRole("menuitem", { name: "Reset to preset" }),
  );
  await act(async () => {
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Reset" }));
  });
  expect(
    within(screen.getByRole("menu")).getByText("Something went wrong. Try again."),
  ).toBeTruthy();
});

test("a pending reset keeps its menu open when the disabled button drops focus (#383)", async () => {
  const { store } = setup();
  let land = () => {};
  vi.spyOn(store, "commit").mockImplementation(() => new Promise<void>((r) => (land = r)));
  const list = openManager();
  fireEvent.click(within(list).getByRole("button", { name: "Gaming actions" }));
  fireEvent.click(
    within(screen.getByRole("menu")).getByRole("menuitem", { name: "Reset to preset" }),
  );
  const button = within(screen.getByRole("menu")).getByRole("menuitem", { name: "Reset" });
  fireEvent.click(button);
  // Browsers blur a focused button when it becomes disabled (pending).
  fireEvent.blur(button, { relatedTarget: null });
  await act(async () => land());
  const menu = screen.getByRole("menu");
  expect(within(menu).getByText("Done ✓")).toBeTruthy();
  expect(within(menu).getByRole("menuitem", { name: "Close" })).toBeTruthy();
});

test("import shows validation errors, warnings and a preview, then stores the layout", async () => {
  const { store } = setup();
  openManager();
  fireEvent.click(screen.getByRole("button", { name: "Import" }));
  const dialog = screen.getByRole("dialog", { name: "Import layout" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Paste JSON" }));
  const text = within(dialog).getByRole("textbox", { name: "Layout JSON" });
  const importButton = within(dialog).getByRole("button", { name: "Import layout" });

  fireEvent.change(text, { target: { value: '{"name": "X", "widgets": {}, "contexts": {}}' } });
  expect(within(dialog).getByText(/^contexts\.desktop: /)).toBeTruthy();
  expect((importButton as HTMLButtonElement).disabled).toBe(true);

  const layout = {
    ...gaming,
    name: "Valorant Pro",
    widgets: {
      ...gaming.widgets,
      "feed-1": { widget: "core.activity-feed", settings: { minAmount: "5" } },
    },
  };
  fireEvent.change(text, { target: { value: JSON.stringify(layout) } });
  expect(within(dialog).getByRole("heading", { name: "Valorant Pro" })).toBeTruthy();
  expect(within(dialog).getByText("Desktop: yes · OBS dock: yes · Mobile: no")).toBeTruthy();
  expect(within(dialog).getByText("Widgets (5)")).toBeTruthy();
  expect(within(dialog).getAllByText("not installed")).toHaveLength(4);
  expect(within(dialog).getByText(/^feed-1 · settings\.minAmount: /)).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("tab", { name: "OBS dock" }));
  const mobile = within(dialog).getByRole("tab", { name: "Mobile" });
  expect(mobile.getAttribute("aria-disabled")).toBe("true");
  expect(mobile.title).toBe(
    "This layout has no mobile arrangement: phones show the desktop panels in one column",
  );

  await act(async () => fireEvent.click(importButton));
  const imported = store.get().layouts[store.get().active];
  expect(imported?.name).toBe("Valorant Pro");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the import dialog moves focus inside and keeps it there (#475)", () => {
  setup();
  openManager();
  fireEvent.click(screen.getByRole("button", { name: "Import" }));
  const dialog = screen.getByRole("dialog", { name: "Import layout" });
  const close = within(dialog).getByRole("button", { name: "Close" });
  expect(document.activeElement).toBe(close);
  // "Import layout" is disabled until there is a layout: Cancel is the last control.
  const cancel = within(dialog).getByRole("button", { name: "Cancel" });
  cancel.focus();
  fireEvent.keyDown(cancel, { key: "Tab" });
  expect(document.activeElement).toBe(close);
  fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(cancel);
});
