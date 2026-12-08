// SPDX-License-Identifier: MIT
// @vitest-environment happy-dom
import { act, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { expect, test } from "vitest";
import { viewerCount } from "../examples/viewer-count.ts";
import { createWidgetRegistry, resolveSettings, WidgetHostProvider } from "../src/index.ts";
import { fakeHost } from "../src/testing.ts";

test("one widget added twice renders each instance with its own settings", () => {
  const registry = createWidgetRegistry();
  registry.register(viewerCount);
  const { host, stats } = fakeHost();
  // As stored in a layout's `widgets` map: same widget, different settings.
  const instances = {
    "count-1": { widget: "example.viewer-count", settings: {} },
    "count-2": {
      widget: "example.viewer-count",
      settings: { platforms: ["tiktok"], label: "TikTok" },
    },
  };
  render(
    createElement(
      WidgetHostProvider,
      { host },
      Object.entries(instances).map(([instanceId, { widget, settings }]) => {
        const def = registry.get(widget);
        if (!def) throw new Error(widget);
        return createElement(def.component, {
          key: instanceId,
          instanceId,
          settings: resolveSettings(def, settings),
          setSettings: () => {},
        });
      }),
    ),
  );
  act(() =>
    stats.set([
      { platform: "twitch", viewers: 120, updatedAt: 1 },
      { platform: "tiktok", viewers: 30, updatedAt: 1 },
    ]),
  );
  // getByText throws unless exactly one element matches.
  expect(screen.getByText("Viewers: 150")).toBeDefined();
  expect(screen.getByText("TikTok: 30")).toBeDefined();
});
