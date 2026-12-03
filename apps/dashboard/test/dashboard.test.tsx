// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { defineWidget } from "@hypedesk/widget-sdk";
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { Dashboard, type DashboardProps } from "../src/Dashboard.tsx";
import type { Layout } from "../src/layout.ts";

afterEach(() => document.body.replaceChildren());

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
