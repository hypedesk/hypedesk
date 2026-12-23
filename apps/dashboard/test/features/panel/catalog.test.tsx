// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { createWidgetRegistry, defineWidget } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { z } from "zod";
import { App } from "../../../src/app/App.tsx";
import { AddWidgetPanel } from "../../../src/features/panel/AddWidgetPanel.tsx";
import { registry } from "../../../src/features/panel/registry.ts";
import { i18n, languages } from "../../../src/lib/i18n.ts";
import { fakeCore } from "../../support/fake-core.ts";
import { fakeThemes } from "../../support/fake-themes.ts";

const widget = (id: string, name: string, description: string, category: "chat" | "metrics") =>
  defineWidget({
    id,
    name,
    description,
    icon: "x",
    category,
    settingsSchema: z.object({}),
    defaultSettings: {},
    component: () => null,
  });

const defs = [
  widget("core.chat", "Unified chat", "Every platform in one list", "chat"),
  widget("core.viewer-metrics", "Viewer metrics", "Viewers per platform", "metrics"),
  widget("community.death-counter", "Death counter", "Cuántas veces moriste", "metrics"),
];

const setup = () => {
  const onAdd = vi.fn();
  render(<AddWidgetPanel widgets={defs} onAdd={onAdd} />);
  const names = () =>
    screen.queryAllByRole("listitem").map((li) => li.querySelector("h3")?.textContent);
  return { onAdd, names };
};

test("lists every widget; Add hands its id to the caller", () => {
  const { names, onAdd } = setup();
  expect(names()).toEqual(["Unified chat", "Viewer metrics", "Death counter"]);
  fireEvent.click(screen.getByRole("button", { name: "Add Death counter" }));
  expect(onAdd).toHaveBeenCalledWith("community.death-counter");
});

test("search matches name, description and id, ignoring case and accents", () => {
  const { names } = setup();
  const search = screen.getByRole("searchbox", { name: "Search widgets" });
  fireEvent.change(search, { target: { value: "VIEWER" } });
  expect(names()).toEqual(["Viewer metrics"]);
  fireEvent.change(search, { target: { value: "cuantas" } });
  expect(names()).toEqual(["Death counter"]);
  fireEvent.change(search, { target: { value: "core.chat" } });
  expect(names()).toEqual(["Unified chat"]);
  fireEvent.change(search, { target: { value: "nothing" } });
  expect(names()).toEqual([]);
  expect(screen.getByText('No widgets match "nothing"')).toBeTruthy();
});

test("every built-in widget has a name and a description in every language", () => {
  for (const { id } of registry.list())
    for (const lng of Object.keys(languages))
      for (const group of ["widgetNames", "widgetDescriptions"])
        expect(
          i18n.exists(`${group}.${id}`, { lng, fallbackLng: [] }),
          `${lng} ${group} ${id}`,
        ).toBe(true);
});

test("category chips filter the list and show which one is active", () => {
  const { names } = setup();
  const metrics = screen.getByRole("button", { name: "Metrics" });
  fireEvent.click(metrics);
  expect(metrics.getAttribute("aria-pressed")).toBe("true");
  expect(names()).toEqual(["Viewer metrics", "Death counter"]);
  fireEvent.click(screen.getByRole("button", { name: "All" }));
  expect(names()).toHaveLength(3);
});

test("in the app: edit mode shows the catalog; Add opens the widget, its menu edits its settings", async () => {
  const registry = createWidgetRegistry();
  registry.register(
    defineWidget({
      id: "community.goal-bar",
      name: "Goal bar",
      description: "",
      icon: "x",
      category: "metrics",
      settingsSchema: z.object({ goal: z.number().min(1) }),
      defaultSettings: { goal: 10 },
      component: ({ settings }) => <p>goal {settings.goal}</p>,
    }),
  );
  render(
    <App widgets={registry} host={fakeCore().host} coreAddress="" themes={fakeThemes().themes} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Edit layout" }));
  fireEvent.click(screen.getByRole("button", { name: "Add widget" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Goal bar" }));
  await act(async () => {});
  expect(screen.getByText("goal 10")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Actions for Goal bar" }));
  fireEvent.click(
    within(document.querySelector(".hd-menu") as HTMLElement).getByRole("button", {
      name: "Settings",
    }),
  );
  fireEvent.change(screen.getByRole("spinbutton", { name: "goal" }), { target: { value: "25" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await act(async () => {});
  expect(screen.getByText("goal 25")).toBeTruthy();
  expect(screen.queryByRole("complementary", { name: "Add widget" })).toBeNull();
});
