// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { createWidgetRegistry, defineWidget } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { App } from "../src/App.tsx";
import { createLayoutStore } from "../src/layouts-store.ts";
import { gaming } from "../src/presets.ts";
import { fakeCore } from "./fake-core.ts";
import { fakeThemes } from "./fake-themes.ts";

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
