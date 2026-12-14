// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom

import { readFileSync } from "node:fs";
import { defineWidget } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef, useState } from "react";
import { expect, test, vi } from "vitest";
import { z } from "zod";
import {
  Dashboard,
  type DashboardHandle,
  type DashboardProps,
  dockTheme,
} from "../../../src/features/panel/Dashboard.tsx";
import type { Layout } from "../../../src/features/panel/layouts/layout.ts";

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
  act(() => screen.getByRole("button", { name: "Actions for Chat" }).click());
  act(() => screen.getByRole("button", { name: "Settings" }).click());
  expect(props.onOpenSettings).toHaveBeenCalledWith("chat-1");
});

test("tab actions live in the group header, outside the role=tab element (#340)", async () => {
  const { view } = setup(true);
  await flush();
  const tabs = view.container.querySelectorAll("[role=tab]");
  expect(tabs.length).toBe(2);
  for (const tab of tabs) expect(tab.querySelector("button")).toBeNull();
  const actions = screen.getByRole("button", { name: "Actions for Chat" });
  expect(actions.closest(".dv-right-actions-container")).not.toBeNull();
  expect(screen.getByRole("button", { name: "Remove Chat" }).closest("[role=tab]")).toBeNull();
});

test("compact group actions (#382): one actions menu and ×, SVG icons and no Unicode glyphs", async () => {
  const { view } = setup(true);
  await flush();
  const groups = view.container.querySelectorAll(".hd-group-actions");
  expect(groups.length).toBe(2);
  for (const group of groups) {
    const buttons = [
      ...group.querySelectorAll(":scope > button, :scope > .hd-actions-menu > button"),
    ];
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
      expect.stringMatching(/^Actions for /),
      expect.stringMatching(/^Remove /),
    ]);
    for (const b of buttons) {
      expect(b.querySelector("svg")).not.toBeNull();
      expect(b.textContent).toBe("");
    }
  }
  // × hides on inactive groups through CSS; it marks itself for that rule.
  expect(screen.getByRole("button", { name: "Remove Chat" }).classList).toContain(
    "hd-group-remove",
  );
});

test("the actions menu lists Settings, Move, Float, New window and Remove (danger)", async () => {
  const { props } = setup(true, { layout: tabbed });
  await flush();
  openMove("Actions for Chat");
  const menu = document.querySelector(".hd-menu") as HTMLElement;
  expect([...menu.querySelectorAll("legend")].map((l) => l.textContent)).toEqual([
    "Move",
    "Move to group",
  ]);
  expect(document.activeElement?.textContent).toBe("Settings");
  const remove = screen.getByRole("button", { name: "Remove" });
  expect(remove.classList).toContain("hd-danger");
  act(() => remove.click());
  await flush();
  expect(lastSaved(props)?.widgets["chat-1"]).toBeUndefined();
});

test("tabs animate smoothly unless the user prefers reduced motion (#382)", () => {
  expect(dockTheme(false).tabAnimation).toBe("smooth");
  expect(dockTheme(true).tabAnimation).toBe("default");
  // Stable objects: a new theme object would make dockview re-apply its options.
  expect(dockTheme(false)).toBe(dockTheme(false));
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

test("edit mode can float a panel from its Move menu, which is saved as fractions", async () => {
  const { props } = setup(true);
  await flush();
  act(() => screen.getByRole("button", { name: "Actions for Chat" }).click());
  act(() => screen.getByRole("button", { name: "Float" }).click());
  await flush();
  const saved = vi.mocked(props.onLayoutChange).mock.lastCall?.[0];
  expect(saved?.contexts.desktop.floating?.[0]?.tabs).toEqual(["chat-1"]);
  expect(saved?.contexts.desktop.root).toEqual({ tabs: ["x-1"] });
});

test("group actions are hidden outside edit mode", () => {
  setup(false);
  expect(screen.queryByRole("button", { name: /^Move/ })).toBeNull();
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

test("an added instance (#379) opens in the last used grid group, never a floating one, active, focused and flashed", async () => {
  const three: Layout = {
    ...layout,
    widgets: { ...layout.widgets, "x-2": { widget: "community.missing", settings: {} } },
    contexts: {
      desktop: {
        root: {
          split: "row",
          children: [
            { size: 0.3, tabs: ["chat-1"] },
            { size: 0.3, tabs: ["x-1"] },
            { size: 0.4, tabs: ["x-2"] },
          ],
        },
      },
    },
  };
  const { view, props } = setup(true, { layout: three });
  await flush();
  // Chat joins the third group (now the last used grid group), then floats: the floating window
  // is the active group when the catalog adds a widget.
  act(() => screen.getByRole("button", { name: "Actions for Chat" }).click());
  // Both other groups hold an unknown widget; the second one listed is x-2's.
  act(() => screen.getAllByRole("button", { name: "Unknown widget" })[1]?.click());
  await flush();
  act(() => screen.getByRole("button", { name: "Actions for Chat" }).click());
  act(() => screen.getByRole("button", { name: "Float" }).click());
  await flush();
  const floated = vi.mocked(props.onLayoutChange).mock.lastCall?.[0] as Layout;
  const added: Layout = {
    ...floated,
    widgets: { ...floated.widgets, "chat-2": { widget: "community.chat", settings: {} } },
  };
  view.rerender(<Dashboard {...props} layout={added} />);
  await flush();
  const saved = vi.mocked(props.onLayoutChange).mock.lastCall?.[0];
  expect(saved?.contexts.desktop.floating?.[0]?.tabs).toEqual(["chat-1"]);
  expect(saved?.contexts.desktop.root).toMatchObject({
    children: [{ tabs: ["x-1"] }, { tabs: ["x-2", "chat-2"] }],
  });
  // Wait for the focus (next frame).
  await act(() => new Promise((r) => requestAnimationFrame(r)));
  const tab = document.activeElement as HTMLElement;
  expect(tab.querySelector("[data-panel='chat-2']")).not.toBeNull();
  expect(tab.getAttribute("aria-selected")).toBe("true");
  const group = tab.closest(".dv-groupview") as HTMLElement;
  expect(group.classList.contains("hd-flash")).toBe(true);
  await act(() => new Promise((r) => setTimeout(r, 650)));
  expect(group.classList.contains("hd-flash")).toBe(false);
});

test("with every panel floating, an added instance (#379) opens a new grid group", async () => {
  const floating: Layout = {
    ...layout,
    contexts: {
      desktop: {
        root: { split: "row", children: [] },
        floating: [{ box: { x: 0.1, y: 0.1, width: 0.3, height: 0.3 }, tabs: ["chat-1", "x-1"] }],
      },
    },
  };
  const { view, props } = setup(true, { layout: floating });
  await flush();
  const added: Layout = {
    ...floating,
    widgets: { ...floating.widgets, "chat-2": { widget: "community.chat", settings: {} } },
  };
  view.rerender(<Dashboard {...props} layout={added} />);
  await flush();
  const saved = vi.mocked(props.onLayoutChange).mock.lastCall?.[0];
  expect(saved?.contexts.desktop.floating?.[0]?.tabs).toEqual(["chat-1", "x-1"]);
  expect(saved?.contexts.desktop.root).toEqual({ tabs: ["chat-2"] });
});

test("the flash (#379) is disabled under prefers-reduced-motion", () => {
  const css = readFileSync(
    `${import.meta.dirname}/../../../src/features/panel/dashboard.css`,
    "utf8",
  );
  const block = css.slice(
    css.indexOf("/* ---- Add widget flash (#379)"),
    css.indexOf("/* ---- end #379"),
  );
  expect(block).toContain("var(--color-accent)");
  expect(block).toMatch(
    /prefers-reduced-motion: reduce\)\s*\{\s*\.hd-dockview \.dv-groupview\.hd-flash::after\s*\{\s*display: none/,
  );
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
    style.textContent = readFileSync(
      `${import.meta.dirname}/../../../src/features/panel/dashboard.css`,
      "utf8",
    );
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

// --- Keyboard "Move…" menu (#381) ---------------------------------------------------------------
const tabbed: Layout = {
  ...layout,
  widgets: { ...layout.widgets, "chat-2": { widget: "community.chat", settings: {} } },
  contexts: {
    desktop: {
      root: {
        split: "row",
        children: [
          { size: 0.5, tabs: ["chat-1", "chat-2"] },
          { size: 0.5, tabs: ["x-1"] },
        ],
      },
    },
  },
};
const lastSaved = (props: DashboardProps) => vi.mocked(props.onLayoutChange).mock.lastCall?.[0];
const openMove = (name: string) => act(() => screen.getByRole("button", { name }).click());
// dockview keeps its own live region inside the dashboard too.
const status = () => document.querySelector(".hd-dashboard > [role=status]")?.textContent;

test("the actions menu opens from the keyboard and lists settings, moves, float, new window and remove", async () => {
  setup(true, { layout: tabbed });
  await flush();
  const trigger = screen.getByRole("button", { name: "Actions for Chat" });
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  trigger.focus();
  openMove("Actions for Chat");
  const menu = document.getElementById(trigger.getAttribute("aria-controls") ?? "") as HTMLElement;
  // Fixed to the window: dockview groups clip their overflow, which would cut the menu off.
  expect(menu.style.position).toBe("fixed");
  const items = [...menu.querySelectorAll("button")].map((b) => b.textContent);
  expect(items).toEqual([
    "Settings",
    "Move tab right",
    "Split left",
    "Split right",
    "Split up",
    "Split down",
    "Unknown widget",
    "Float",
    "New window",
    "Remove",
  ]);
  // The first item takes the focus and arrows move through the rest.
  expect(document.activeElement?.textContent).toBe("Settings");
  fireEvent.keyDown(menu, { key: "ArrowDown" });
  expect(document.activeElement?.textContent).toBe("Move tab right");
});

test("Split right puts the panel in a new group beside its own, saved and announced", async () => {
  const { props } = setup(true, { layout: tabbed });
  await flush();
  openMove("Actions for Chat");
  act(() => screen.getByRole("button", { name: "Split right" }).click());
  await flush();
  expect(lastSaved(props)?.contexts.desktop.root).toMatchObject({
    split: "row",
    children: [{ tabs: ["chat-2"] }, { tabs: ["chat-1"] }, { tabs: ["x-1"] }],
  });
  expect(status()).toBe("Chat moved right.");
});

test("Move to group puts the panel in that group as a tab", async () => {
  const { props } = setup(true);
  await flush();
  openMove("Actions for Chat");
  act(() => screen.getByRole("button", { name: "Unknown widget" }).click());
  await flush();
  expect(lastSaved(props)?.contexts.desktop.root).toMatchObject({ tabs: ["x-1", "chat-1"] });
  expect(status()).toBe("Chat moved to the group with Unknown widget.");
});

test("Move tab right reorders the tab within its group", async () => {
  const { props } = setup(true, { layout: tabbed });
  await flush();
  openMove("Actions for Chat");
  act(() => screen.getByRole("button", { name: "Move tab right" }).click());
  await flush();
  expect(lastSaved(props)?.contexts.desktop.root).toMatchObject({
    children: [{ tabs: ["chat-2", "chat-1"] }, { tabs: ["x-1"] }],
  });
  expect(status()).toBe("Chat moved to tab 2 of 2.");
});

test("splitActive (Alt+Shift+arrows) splits the active panel, or says it cannot move", async () => {
  const ref = createRef<DashboardHandle>();
  const oneGroup: Layout = {
    name: "Test",
    widgets: {
      "chat-1": { widget: "community.chat", settings: {} },
      "chat-2": { widget: "community.chat", settings: {} },
    },
    contexts: { desktop: { root: { tabs: ["chat-1", "chat-2"] } } },
  };
  const { props, view } = setup(true, { layout: oneGroup, ref });
  await flush();
  // The panel to move is the active one of the group holding the focus.
  view.container.querySelector<HTMLElement>(".dv-tab")?.focus();
  act(() => ref.current?.splitActive("down"));
  await flush();
  expect(lastSaved(props)?.contexts.desktop.root).toMatchObject({
    split: "column",
    children: [{ tabs: ["chat-2"] }, { tabs: ["chat-1"] }],
  });
  expect(status()).toBe("Chat moved down.");
  // Alone in its group with no group below: nothing moves (happy-dom has no geometry).
  const calls = vi.mocked(props.onLayoutChange).mock.calls.length;
  act(() => ref.current?.splitActive("down"));
  await flush();
  expect(vi.mocked(props.onLayoutChange).mock.calls.length).toBe(calls);
  expect(status()).toBe("Chat can't move further down.");
});

test("Alt+Shift+arrows on a focused tab reach the window instead of dockview's tab focus", async () => {
  const { view } = setup(true, { layout: tabbed });
  await flush();
  const seen: string[] = [];
  const listener = (e: KeyboardEvent) => !e.defaultPrevented && seen.push(e.key);
  addEventListener("keydown", listener);
  try {
    const tab = view.container.querySelector<HTMLElement>(".dv-tab") as HTMLElement;
    tab.focus();
    act(() => {
      tab.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          altKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(document.activeElement).toBe(tab);
  } finally {
    removeEventListener("keydown", listener);
  }
  expect(seen).toEqual(["ArrowRight"]);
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

// #384: a layout change re-renders only the panels it touches.
const renders: Record<string, number> = {};
const setters: Record<string, unknown[]> = {};
const probe = defineWidget({
  id: "community.probe",
  name: "Probe",
  description: "",
  icon: "chat",
  category: "utility",
  settingsSchema: z.object({ n: z.number() }),
  defaultSettings: { n: 0 },
  component: ({ instanceId, settings, setSettings }) => {
    renders[instanceId] = (renders[instanceId] ?? 0) + 1;
    setters[instanceId] = [...(setters[instanceId] ?? []), setSettings];
    return (
      <button type="button" onClick={() => setSettings({ n: settings.n + 1 })}>
        {instanceId} {settings.n}
      </button>
    );
  },
});
const probeRegistry = { get: (id: string) => (id === probe.id ? probe : undefined) };
const probes: Layout = {
  name: "Test",
  widgets: {
    "p-1": { widget: "community.probe", settings: {} },
    "p-2": { widget: "community.probe", settings: {} },
    "p-3": { widget: "community.probe", settings: {} },
  },
  contexts: {
    desktop: {
      root: {
        split: "row",
        children: [
          { size: 0.34, tabs: ["p-1"] },
          { size: 0.33, tabs: ["p-2"] },
          { size: 0.33, tabs: ["p-3"] },
        ],
      },
    },
  },
};

/** A Dashboard whose saves come back as its layout, as in App. */
function Stateful() {
  const [current, setCurrent] = useState(probes);
  return (
    <Dashboard
      layout={current}
      context="desktop"
      registry={probeRegistry}
      editMode
      onLayoutChange={setCurrent}
      onOpenSettings={() => {}}
    />
  );
}
const resetCounts = () => {
  for (const id of Object.keys(renders)) delete renders[id];
  for (const id of Object.keys(setters)) delete setters[id];
};

test("moving a panel re-renders only the moved panel, not the others (#384)", async () => {
  render(<Stateful />);
  await flush();
  resetCounts();
  act(() => screen.getAllByRole("button", { name: "Actions for Probe" })[0]?.click());
  // The menu lists the other groups, each named by its tabs: move p-1 into p-2's group.
  act(() => screen.getAllByRole("button", { name: "Probe" })[0]?.click());
  await flush();
  expect(document.querySelectorAll(".dv-groupview")).toHaveLength(2);
  // p-1 moved into p-2's group; p-2 and p-3 did not move.
  expect(renders["p-2"]).toBeUndefined();
  expect(renders["p-3"]).toBeUndefined();
});

test("a settings change re-renders only that widget and keeps setSettings stable (#384)", async () => {
  render(<Stateful />);
  await flush();
  resetCounts();
  act(() => screen.getByRole("button", { name: "p-2 0" }).click());
  await flush();
  expect(screen.getByRole("button", { name: "p-2 1" })).toBeTruthy();
  expect(Object.keys(renders)).toEqual(["p-2"]);
  act(() => screen.getByRole("button", { name: "p-2 1" }).click());
  await flush();
  expect(screen.getByRole("button", { name: "p-2 2" })).toBeTruthy();
  // The same setter across every render of the instance.
  expect(new Set(setters["p-2"]).size).toBe(1);
});

// --- Floating groups (#377) ---------------------------------------------------------------------
function floatChat() {
  act(() => screen.getByRole("button", { name: "Actions for Chat" }).click());
  act(() => screen.getByRole("button", { name: "Float" }).click());
  return flush();
}
const floatingWindow = (c: HTMLElement) => c.querySelector(".dv-resize-container") as HTMLElement;

test(
  "floating groups are lifted with a shadow, outline and radius from the theme tokens",
  withDashboardCss(async () => {
    const { view } = setup(true);
    await flush();
    await floatChat();
    // Distinct token values show that each property comes from its theme token.
    const root = document.documentElement.style;
    root.setProperty("--color-bg-app", "rgb(1, 2, 3)");
    root.setProperty("--color-border-default", "rgb(4, 5, 6)");
    root.setProperty("--radius-panel", "7px");
    try {
      const style = getComputedStyle(floatingWindow(view.container));
      expect(style.boxShadow).toContain("rgb(1, 2, 3)");
      expect(style.outline).toContain("rgb(4, 5, 6)");
      expect(style.outlineStyle).toBe("solid");
      expect(style.borderRadius).toBe("7px");
    } finally {
      for (const p of ["--color-bg-app", "--color-border-default", "--radius-panel"]) {
        root.removeProperty(p);
      }
    }
  }),
);

test(
  "edit mode turns off text selection in groups, so dragging selects nothing",
  withDashboardCss(async () => {
    const { view } = setup(true);
    await flush();
    expect(getComputedStyle(firstGroup(view.container)).userSelect).toBe("none");
  }),
);

test(
  "locked mode keeps text selection, so chat text can still be copied",
  withDashboardCss(async () => {
    const { view } = setup(false);
    await flush();
    expect(getComputedStyle(firstGroup(view.container)).userSelect).not.toBe("none");
  }),
);

test("a floating group cannot be dragged outside the dashboard", async () => {
  const { view } = setup(true);
  await flush();
  await floatChat();
  const box = floatingWindow(view.container);
  // happy-dom has no layout: a 1000×800 dashboard, and the window at its style position and size.
  const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    if (this !== box) return DOMRect.fromRect({ x: 0, y: 0, width: 1000, height: 800 });
    const px = (v: string) => Number.parseFloat(v) || 0;
    const { left, top, width, height } = box.style;
    return DOMRect.fromRect({ x: px(left), y: px(top), width: px(width), height: px(height) });
  });
  try {
    const content = box.querySelector(".dv-groupview") as HTMLElement;
    fireEvent.pointerDown(content, { shiftKey: true, clientX: 110, clientY: 110 });
    fireEvent.pointerMove(window, { clientX: 110, clientY: 110 }); // dockview takes the grab offset here
    // Far past the top left corner: dockview's default lets all but 100px leave the screen.
    fireEvent.pointerMove(window, { clientX: -500, clientY: -500 });
    fireEvent.pointerUp(window);
    expect(box.style.left).toBe("0px");
    expect(box.style.top).toBe("0px");
  } finally {
    rect.mockRestore();
  }
});

const emptyLayout: Layout = {
  name: "Test",
  widgets: {},
  contexts: { desktop: { root: { tabs: [] } } },
};

test("removing every panel shows the empty-layout watermark and saves an empty root (#385)", async () => {
  const { props } = setup(true, { onAddWidget: vi.fn() });
  await flush();
  expect(screen.queryByText("No widgets")).toBeNull();
  act(() => screen.getByRole("button", { name: "Remove Chat" }).click());
  await flush();
  act(() => screen.getByRole("button", { name: /^Remove/ }).click());
  await flush();
  expect(screen.getByText("No widgets")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Add widget" })).toBeTruthy();
  const saved = vi.mocked(props.onLayoutChange).mock.lastCall?.[0];
  expect(saved?.contexts.desktop.root).toEqual({ tabs: [] });
  expect(saved?.widgets).toEqual({});
});

test.each([false, true])(
  "an empty layout shows the watermark, whose Add widget opens the catalog (edit mode %s)",
  async (editMode) => {
    const onAddWidget = vi.fn();
    const { view } = setup(editMode, { layout: emptyLayout, onAddWidget });
    await flush();
    expect(view.container.querySelectorAll(".dv-groupview").length).toBe(0);
    const add = screen.getByRole("button", { name: "Add widget" });
    add.focus();
    expect(document.activeElement).toBe(add);
    act(() => add.click());
    expect(onAddWidget).toHaveBeenCalledOnce();
  },
);
