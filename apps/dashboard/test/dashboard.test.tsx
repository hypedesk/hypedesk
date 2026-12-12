// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { defineWidget } from "@hypedesk/widget-sdk";
import { act, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { z } from "zod";
import { Dashboard, type DashboardProps } from "../src/Dashboard.tsx";
import type { Layout } from "../src/layout.ts";

const chat = defineWidget({
  id: "community.chat",
  name: "Chat",
  description: "",
  icon: "chat",
  category: "chat",
  minSize: { width: 240, height: 200 },
  settingsSchema: z.object({ greeting: z.string() }),
  defaultSettings: { greeting: "hello" },
  component: ({ settings }) => <p>{settings.greeting}</p>,
});
const flush = () => act(async () => {});
const tabsDraggable = (c: HTMLElement) =>
  [...c.querySelectorAll<HTMLElement>(".dv-tab")].map((t) => t.draggable);

const registry = { get: (id: string) => (id === chat.id ? chat : undefined) };

const layout: Layout = {
  name: "Test",
  widgets: {
    "chat-1": { widget: "community.chat", settings: {} },
    "x-1": { widget: "community.missing", settings: {} },
  },
  contexts: {
    desktop: {
      root: {
        split: "row",
        children: [
          { size: 0.5, tabs: ["chat-1"] },
          { size: 0.5, tabs: ["x-1"] },
        ],
      },
    },
  },
};

function setup(editMode: boolean, extra: Partial<DashboardProps> = {}) {
  const props: DashboardProps = {
    layout,
    context: "desktop",
    registry,
    editMode,
    onLayoutChange: vi.fn(),
    onOpenSettings: vi.fn(),
    ...extra,
  };
  const view = render(<Dashboard {...props} />);
  const root = () => view.container.querySelector(".dv-dockview") as HTMLElement;
  return { props, view, root };
}

test("renders registered widgets with resolved settings and a placeholder for unknown ones", () => {
  setup(false);
  expect(screen.getByText("hello")).toBeTruthy();
  expect(screen.getByText('Widget "community.missing" is not installed')).toBeTruthy();
});

test("outside edit mode: no tab drag, no sash resize, no remove or settings", async () => {
  const { view, props } = setup(false);
  await flush();
  expect(props.onLayoutChange).not.toHaveBeenCalled();
  expect(tabsDraggable(view.container)).toEqual([false, false]);
  // A locked grid disables its sashes.
  expect(
    view.container.querySelector(".dv-split-view-container.dv-splitview-disabled"),
  ).not.toBeNull();
  expect(screen.queryByRole("button", { name: /remove/i })).toBeNull();
  expect(screen.queryByRole("button", { name: /settings/i })).toBeNull();
  expect(view.container.querySelector(".dv-default-tab-action")).toBeNull();
});

test("edit mode unlocks drag and sashes and shows settings and remove", async () => {
  const { view, props } = setup(false);
  view.rerender(<Dashboard {...props} editMode />);
  await flush();
  expect(tabsDraggable(view.container)).toEqual([true, true]);
  expect(view.container.querySelector(".dv-splitview-disabled")).toBeNull();
  act(() => screen.getByRole("button", { name: "Chat settings" }).click());
  expect(props.onOpenSettings).toHaveBeenCalledWith("chat-1");
});

test("tab actions live in the group header, outside the role=tab element (#340)", async () => {
  const { view } = setup(true);
  await flush();
  const tabs = view.container.querySelectorAll("[role=tab]");
  expect(tabs.length).toBe(2);
  for (const tab of tabs) expect(tab.querySelector("button")).toBeNull();
  const settings = screen.getByRole("button", { name: "Chat settings" });
  expect(settings.closest(".dv-right-actions-container")).not.toBeNull();
  expect(screen.getByRole("button", { name: "Remove Chat" }).closest("[role=tab]")).toBeNull();
});

test("remove takes the instance out of the layout", async () => {
  const { props } = setup(true);
  await flush();
  act(() => screen.getByRole("button", { name: "Remove Chat" }).click());
  await flush();
  const saved = vi.mocked(props.onLayoutChange).mock.lastCall?.[0];
  expect(saved?.contexts.desktop.root).toEqual({ tabs: ["x-1"] });
  expect(Object.keys(saved?.widgets ?? {})).toEqual(["x-1"]);
});

test("edit mode can float a group, which is saved as fractions", async () => {
  const { props } = setup(true);
  await flush();
  act(() => screen.getAllByRole("button", { name: "Float" })[0]?.click());
  await flush();
  const saved = vi.mocked(props.onLayoutChange).mock.lastCall?.[0];
  expect(saved?.contexts.desktop.floating?.[0]?.tabs).toEqual(["chat-1"]);
  expect(saved?.contexts.desktop.root).toEqual({ tabs: ["x-1"] });
});

test("group actions are hidden outside edit mode", () => {
  setup(false);
  expect(screen.queryByRole("button", { name: "Float" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Pop out" })).toBeNull();
});

test("an instance added to the layout opens as a tab in the active group and is saved", async () => {
  const { view, props } = setup(true);
  await flush();
  const added: Layout = {
    ...layout,
    widgets: {
      ...layout.widgets,
      "chat-2": { widget: "community.chat", settings: { greeting: "hey" } },
    },
  };
  view.rerender(<Dashboard {...props} layout={added} />);
  await flush();
  expect(screen.getByText("hey")).toBeTruthy();
  const saved = vi.mocked(props.onLayoutChange).mock.lastCall?.[0];
  expect(JSON.stringify(saved?.contexts.desktop.root)).toContain('"chat-2"');
  expect(saved?.widgets["chat-2"]).toEqual({
    widget: "community.chat",
    settings: { greeting: "hey" },
  });
});

test("tab titles use the widget's name, never its id", () => {
  const { view } = setup(false);
  const titles = [...view.container.querySelectorAll(".hd-tab-title")].map((t) => t.textContent);
  expect(titles).toEqual(["Chat", "Unknown widget"]);
});

let lastSetSettings: (patch: { count?: number }) => void = () => {};
const counter = defineWidget({
  id: "community.counter",
  name: "Counter",
  description: "",
  icon: "chat",
  category: "utility",
  settingsSchema: z.object({ count: z.number().int().max(2), label: z.string() }),
  defaultSettings: { count: 0, label: "n" },
  component: ({ settings, setSettings }) => (
    <button type="button" onClick={() => setSettings({ count: settings.count + 1 })}>
      body {settings.count}
    </button>
  ),
  header: ({ settings, setSettings }) => {
    lastSetSettings = setSettings;
    return (
      <button type="button" onClick={() => setSettings({ count: settings.count + 1 })}>
        header {settings.count}
      </button>
    );
  },
});

function counterSetup(editMode: boolean, stored: Record<string, unknown> = { label: "kept" }) {
  return setup(editMode, {
    registry: { get: (id) => (id === counter.id ? counter : undefined) },
    layout: {
      name: "Test",
      widgets: { "c-1": { widget: "community.counter", settings: stored } },
      contexts: { desktop: { root: { split: "row", children: [{ size: 1, tabs: ["c-1"] }] } } },
    },
  });
}

test("a widget's header renders in its panel header, in and outside edit mode", () => {
  for (const editMode of [false, true]) {
    const { root, view } = counterSetup(editMode);
    const header = root().querySelector(".dv-tabs-and-actions-container") as HTMLElement;
    expect(header.textContent).toContain("header 0");
    view.unmount();
  }
});

test("setSettings merges a patch into the instance's stored settings and saves the layout", () => {
  const { props } = counterSetup(false);
  screen.getByRole("button", { name: "header 0" }).click();
  const saved = vi.mocked(props.onLayoutChange).mock.lastCall?.[0];
  expect(saved?.widgets["c-1"]?.settings).toEqual({ label: "kept", count: 1 });
  screen.getByRole("button", { name: "body 0" }).click();
  expect(vi.mocked(props.onLayoutChange)).toHaveBeenCalledTimes(2);
});

test("setSettings rejects a patch that fails the settings schema", () => {
  const { props } = counterSetup(false, { count: 2 });
  expect(screen.getByRole("button", { name: "header 2" })).toBeTruthy();
  expect(() => lastSetSettings({ count: 3 })).toThrow();
  expect(props.onLayoutChange).not.toHaveBeenCalled();
});

// #369: dockview's tablist closes a tab on Delete/Backspace and ignores `locked`.
const pressOnTab = (c: HTMLElement, key: string) => {
  const tab = c.querySelector<HTMLElement>(".dv-tab") as HTMLElement;
  tab.focus();
  act(() => {
    tab.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
};

test.each([false, true])(
  "Delete/Backspace on a tab never closes a panel (edit mode: %s)",
  async (editMode) => {
    const { view, props } = setup(editMode);
    await flush();
    pressOnTab(view.container, "Backspace");
    pressOnTab(view.container, "Delete");
    await flush();
    expect(view.container.querySelectorAll(".dv-tab")).toHaveLength(2);
    for (const [saved] of vi.mocked(props.onLayoutChange).mock.calls) {
      expect(Object.keys(saved.widgets)).toEqual(["chat-1", "x-1"]);
    }
  },
);

test("Delete on a tab still reaches window shortcuts (delete message)", async () => {
  const { view } = setup(false);
  await flush();
  const seen: string[] = [];
  const listener = (e: KeyboardEvent) => seen.push(e.key);
  addEventListener("keydown", listener);
  try {
    pressOnTab(view.container, "Delete");
  } finally {
    removeEventListener("keydown", listener);
  }
  expect(seen).toEqual(["Delete"]);
});

// Fresh mounts per mode: happy-dom does not recompute styles when an ancestor's class changes.
function withDashboardCss(run: () => Promise<void>) {
  return async () => {
    const style = document.createElement("style");
    style.textContent = readFileSync(`${import.meta.dirname}/../src/dashboard.css`, "utf8");
    document.head.append(style);
    try {
      await run();
    } finally {
      style.remove();
    }
  };
}
const firstTab = (c: HTMLElement) => c.querySelector(".dv-tab") as Element;
const firstGroup = (c: HTMLElement) => c.querySelector(".dv-groupview") as Element;

test(
  "edit mode shows a grab cursor and grip on tabs and a dashed group outline (#373)",
  withDashboardCss(async () => {
    const { view } = setup(true);
    await flush();
    expect(getComputedStyle(firstTab(view.container)).cursor).toBe("grab");
    const outline = getComputedStyle(firstGroup(view.container));
    expect(outline.outlineStyle).toBe("dashed");
    expect(outline.outlineWidth).toBe("1px");
    const grip = firstTab(view.container).querySelector(".hd-tab-grip") as Element;
    // Decorative, left of the title, and out of the tab's accessible name.
    expect(grip.getAttribute("aria-hidden")).toBe("true");
    expect(grip.nextElementSibling?.className).toBe("hd-tab-title");
  }),
);

test(
  "locked mode shows no drag affordances (#373)",
  withDashboardCss(async () => {
    const { view, props } = setup(false);
    await flush();
    expect(getComputedStyle(firstTab(view.container)).cursor).not.toBe("grab");
    expect(getComputedStyle(firstGroup(view.container)).outlineStyle).not.toBe("dashed");
    expect(view.container.querySelector(".hd-tab-grip")).toBeNull();
    // Leaving edit mode takes the grip away again.
    view.rerender(<Dashboard {...props} editMode />);
    await flush();
    view.rerender(<Dashboard {...props} editMode={false} />);
    await flush();
    expect(view.container.querySelector(".hd-tab-grip")).toBeNull();
  }),
);

test("tabs carry their full title as a tooltip, since narrow groups truncate them (#349)", async () => {
  const { view } = setup(true);
  await flush();
  const titles = [...view.container.querySelectorAll(".hd-tab")].map((t) =>
    t.getAttribute("title"),
  );
  expect(titles).toContain("Chat");
});

test("a layout changed from outside (undo, #374) reloads the arrangement without saving it", async () => {
  const { view, props } = setup(true);
  await flush();
  act(() => screen.getByRole("button", { name: "Remove Chat" }).click());
  await flush();
  const removed = vi.mocked(props.onLayoutChange).mock.lastCall?.[0] as Layout;
  view.rerender(<Dashboard {...props} layout={removed} />);
  await flush();
  expect(screen.queryByText("hello")).toBeNull();
  vi.mocked(props.onLayoutChange).mockClear();
  // Undo hands back the previous layout: the removed panel returns where it was.
  view.rerender(<Dashboard {...props} layout={layout} />);
  await flush();
  expect(screen.getByText("hello")).toBeTruthy();
  expect(view.container.querySelectorAll(".dv-groupview")).toHaveLength(2);
  expect(props.onLayoutChange).not.toHaveBeenCalled();
});
