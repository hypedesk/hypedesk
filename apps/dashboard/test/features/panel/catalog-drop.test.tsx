// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Dragging a widget from the catalog into the layout (#380).

import { readFileSync } from "node:fs";
import { defineWidget } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { DockviewGroupPanel } from "dockview-react";
import { expect, test, vi } from "vitest";
import { z } from "zod";
import { AddWidgetPanel } from "../../../src/features/panel/AddWidgetPanel.tsx";
import { Dashboard, type DashboardProps } from "../../../src/features/panel/Dashboard.tsx";
import { dropPlacement, WIDGET_MIME } from "../../../src/features/panel/drop.ts";
import type { Layout } from "../../../src/features/panel/layouts/layout.ts";

const chat = defineWidget({
  id: "community.chat",
  name: "Chat",
  description: "Live chat",
  icon: "chat",
  category: "chat",
  settingsSchema: z.object({}),
  defaultSettings: {},
  component: () => <p>chat body</p>,
});
const registry = { get: (id: string) => (id === chat.id ? chat : undefined) };
const flush = () => act(async () => {});

const group = { id: "g" } as DockviewGroupPanel;

test("a drop on a group's side splits that group", () => {
  expect(dropPlacement({ position: "left", group })).toEqual({
    referenceGroup: group,
    direction: "left",
  });
  expect(dropPlacement({ position: "right", group })).toEqual({
    referenceGroup: group,
    direction: "right",
  });
  expect(dropPlacement({ position: "top", group })).toEqual({
    referenceGroup: group,
    direction: "above",
  });
  expect(dropPlacement({ position: "bottom", group })).toEqual({
    referenceGroup: group,
    direction: "below",
  });
});

test("a drop in a group's middle or tab bar adds a tab, at the tab index when there is one", () => {
  expect(dropPlacement({ position: "center", group })).toEqual({ referenceGroup: group });
  expect(dropPlacement({ position: "center", group, index: 2 })).toEqual({
    referenceGroup: group,
    index: 2,
  });
});

test("a drop on the layout's outer edge splits the whole layout on that side", () => {
  expect(dropPlacement({ position: "right" })).toEqual({ direction: "right" });
  expect(dropPlacement({ position: "bottom" })).toEqual({ direction: "below" });
  // An empty layout: wherever dockview puts the first panel.
  expect(dropPlacement({ position: "center" })).toBeUndefined();
});

function dataTransfer() {
  const data = new Map<string, string>();
  return {
    data,
    get types() {
      return [...data.keys()];
    },
    setData: (type: string, value: string) => data.set(type, value),
    getData: (type: string) => data.get(type) ?? "",
  };
}

test("catalog cards are draggable and carry the widget id; the Add button still works", () => {
  const onAdd = vi.fn();
  render(<AddWidgetPanel widgets={[chat]} onAdd={onAdd} />);
  const card = screen.getByRole("heading", { name: "Chat" }).closest("li") as HTMLElement;
  expect(card.getAttribute("draggable")).toBe("true");
  const dt = dataTransfer();
  fireEvent.dragStart(card, { dataTransfer: dt });
  expect(dt.data.get(WIDGET_MIME)).toBe("community.chat");
  // WCAG 2.5.7: dragging is never the only way to add.
  act(() => screen.getByRole("button", { name: "Add Chat" }).click());
  expect(onAdd).toHaveBeenCalledWith("community.chat");
});

const layout: Layout = {
  name: "Test",
  widgets: { "chat-1": { widget: "community.chat", settings: {} } },
  contexts: { desktop: { root: { tabs: ["chat-1"] } } },
};

function setup(editMode = true) {
  const props: DashboardProps = {
    layout,
    context: "desktop",
    registry,
    editMode,
    onLayoutChange: vi.fn(),
  };
  const view = render(<Dashboard {...props} />);
  return { props, view };
}

/**
 * Drags `dt` over the group's content (happy-dom puts the pointer on its left side) and drops it there. Returns the drop overlay's
 * label (#376), which dockview only shows for a drag it accepts.
 */
async function dropOnContent(container: HTMLElement, dt: ReturnType<typeof dataTransfer>) {
  // happy-dom lays nothing out; dockview skips the overlay for a 0 px target.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(400);
  const root = container.querySelector(".hd-dashboard") as HTMLElement;
  root.style.removeProperty("--hd-drop-label");
  const content = container.querySelector(".dv-content-container") as HTMLElement;
  const at = { dataTransfer: dt, clientX: 200, clientY: 200 };
  fireEvent.dragEnter(content, at);
  fireEvent.dragOver(content, at);
  const label = root.style.getPropertyValue("--hd-drop-label");
  fireEvent.drop(content, at);
  await flush();
  vi.restoreAllMocks();
  return label;
}

test("dropping a catalog card adds a new instance there, saved once", async () => {
  const { props, view } = setup();
  await flush();
  const dt = dataTransfer();
  dt.setData(WIDGET_MIME, "community.chat");
  expect(await dropOnContent(view.container, dt)).toBe('"Split left"');
  const added = vi.mocked(props.onLayoutChange).mock.lastCall?.[0] as Layout;
  expect(added.widgets["chat-2"]).toEqual({ widget: "community.chat", settings: {} });

  // App feeds the layout back; the new instance opens where it was dropped.
  view.rerender(<Dashboard {...props} layout={added} />);
  await flush();
  const placed = vi.mocked(props.onLayoutChange).mock.lastCall?.[0] as Layout;
  expect(placed.contexts.desktop?.root).toMatchObject({
    split: "row",
    children: [{ tabs: ["chat-2"] }, { tabs: ["chat-1"] }],
  });
  expect(placed.widgets["chat-2"]).toBeDefined();
});

test("other drags (files, text) show no overlay and add nothing", async () => {
  const { props, view } = setup();
  await flush();
  const dt = dataTransfer();
  dt.setData("text/plain", "hello");
  expect(await dropOnContent(view.container, dt)).toBe("");
  expect(props.onLayoutChange).not.toHaveBeenCalled();
});

test("an unknown widget id adds nothing", async () => {
  const { props, view } = setup();
  await flush();
  const dt = dataTransfer();
  dt.setData(WIDGET_MIME, "community.missing");
  await dropOnContent(view.container, dt);
  expect(props.onLayoutChange).not.toHaveBeenCalled();
});

// The drop overlay is dockview's own (#372), already still under reduced motion.
test("catalog cards show they can be grabbed", () => {
  const css = readFileSync(
    `${import.meta.dirname}/../../../src/features/panel/dashboard.css`,
    "utf8",
  );
  const block = css.slice(
    css.indexOf("Catalog drag (#380)"),
    css.indexOf("end catalog drag (#380)"),
  );
  expect(block).toContain("cursor: grab");
});
