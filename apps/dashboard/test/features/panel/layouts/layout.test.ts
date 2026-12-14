// SPDX-License-Identifier: AGPL-3.0-only
import { Orientation } from "dockview-react";
import { describe, expect, test } from "vitest";
import {
  addInstance,
  contextLayout,
  fromDockview,
  type Layout,
  resolveContext,
  toDockview,
  unplacedInstances,
} from "../../../../src/features/panel/layouts/layout.ts";

const SIZE = { width: 1000, height: 800 };
const defs: Record<string, { name: string; minSize?: { width: number; height: number } }> = {
  "core.chat": { name: "Chat", minSize: { width: 240, height: 200 } },
  "core.activity-feed": { name: "Activity" },
};
const lookup = (id: string) => defs[id];

// The BRIEF §5 example.
const gaming = (): Layout => ({
  name: "Gaming",
  widgets: {
    "chat-1": { widget: "core.chat", settings: {} },
    "feed-1": { widget: "core.activity-feed", settings: {} },
    "metrics-1": { widget: "core.viewer-metrics", settings: {} },
  },
  contexts: {
    desktop: {
      root: {
        split: "row",
        children: [
          { size: 0.25, tabs: ["metrics-1"] },
          { size: 0.5, tabs: ["chat-1"] },
          { size: 0.25, tabs: ["feed-1"] },
        ],
      },
      floating: [],
    },
    dock: {
      root: {
        split: "column",
        children: [
          { size: 0.15, tabs: ["metrics-1"] },
          { size: 0.85, tabs: ["chat-1", "feed-1"], active: "chat-1" },
        ],
      },
      floating: [],
    },
  },
});

const roundTrip = (layout: Layout, ctx: "desktop" | "dock" | "mobile") =>
  fromDockview(toDockview(layout, ctx, SIZE, lookup), layout, ctx);

describe("toDockview", () => {
  test("maps a row split to a horizontal grid with pixel sizes", () => {
    const s = toDockview(gaming(), "desktop", SIZE, lookup);
    expect(s.grid.orientation).toBe(Orientation.HORIZONTAL);
    expect(s.grid.root.type).toBe("branch");
    const children = s.grid.root.data as { size: number; data: { views: string[] } }[];
    expect(children.map((c) => c.size)).toEqual([250, 500, 250]);
    expect(children.map((c) => c.data.views)).toEqual([["metrics-1"], ["chat-1"], ["feed-1"]]);
  });

  test("applies widget minSize as panel constraints and the widget name as title", () => {
    const s = toDockview(gaming(), "desktop", SIZE, lookup);
    expect(s.panels["chat-1"]).toMatchObject({
      title: "Chat",
      minimumWidth: 240,
      minimumHeight: 200,
    });
    expect(s.panels["feed-1"]?.minimumWidth).toBeUndefined();
    // Unregistered widget: still a panel, titled by its widget id.
    expect(s.panels["metrics-1"]?.title).toBe("core.viewer-metrics");
  });

  test("keeps the active tab", () => {
    const s = toDockview(gaming(), "dock", SIZE, lookup);
    const group = (s.grid.root.data as { data: { activeView?: string } }[])[1];
    expect(group?.data.activeView).toBe("chat-1");
  });

  test("flattens a child split with the same direction as its parent", () => {
    const layout = gaming();
    layout.contexts.desktop.root = {
      split: "row",
      children: [
        { size: 0.5, tabs: ["chat-1"] },
        {
          size: 0.5,
          split: "row",
          children: [
            { size: 0.5, tabs: ["feed-1"] },
            { size: 0.5, tabs: ["metrics-1"] },
          ],
        },
      ],
    };
    const children = toDockview(layout, "desktop", SIZE, lookup).grid.root.data as {
      size: number;
    }[];
    expect(children.map((c) => c.size)).toEqual([500, 250, 250]);
  });

  test("converts floating boxes from fractions to pixels", () => {
    const layout = gaming();
    layout.contexts.desktop.floating = [
      { tabs: ["feed-1"], box: { x: 0.1, y: 0.25, width: 0.3, height: 0.5 } },
    ];
    const s = toDockview(layout, "desktop", SIZE, lookup);
    expect(s.floatingGroups?.[0]?.position).toEqual({
      left: 100,
      top: 200,
      width: 300,
      height: 400,
    });
    expect(s.floatingGroups?.[0]?.data?.views).toEqual(["feed-1"]);
  });
});

describe("contextLayout (#350)", () => {
  test("a missing mobile context is one column of the desktop groups, in order", () => {
    const layout = gaming();
    layout.contexts.desktop = {
      root: {
        split: "row",
        children: [
          {
            split: "column",
            children: [{ tabs: ["metrics-1"] }, { tabs: ["chat-1", "feed-1"], active: "feed-1" }],
          },
        ],
      },
      floating: [{ tabs: ["x-1"], box: { x: 0, y: 0, width: 0.5, height: 0.5 } }],
    };
    expect(contextLayout(layout, "mobile")).toEqual({
      root: {
        split: "column",
        children: [
          { tabs: ["metrics-1"], size: 0.3333 },
          { tabs: ["chat-1", "feed-1"], active: "feed-1", size: 0.3333 },
          { tabs: ["x-1"], size: 0.3333 },
        ],
      },
      floating: [],
    });
  });

  test("a missing dock context is generated the same way", () => {
    const layout = gaming();
    delete layout.contexts.dock;
    expect(contextLayout(layout, "dock").root).toEqual({
      split: "column",
      children: [
        { tabs: ["metrics-1"], size: 0.3333 },
        { tabs: ["chat-1"], size: 0.3333 },
        { tabs: ["feed-1"], size: 0.3333 },
      ],
    });
  });

  test("a defined context and desktop are used as they are", () => {
    const layout = gaming();
    expect(contextLayout(layout, "dock")).toBe(layout.contexts.dock);
    expect(contextLayout(layout, "desktop")).toBe(layout.contexts.desktop);
  });
});

describe("fromDockview", () => {
  test("drops groups without views and collapses single-child splits (#371)", () => {
    const layout = gaming();
    const s = toDockview(layout, "desktop", SIZE, lookup);
    type Obj = { type: string; size: number; data: unknown };
    const [metrics, chat, feed] = s.grid.root.data as Obj[];
    if (!metrics || !chat || !feed) throw new Error("expected three leaves");
    // Pop-out leaves an empty reference group; also nest one in a branch.
    (chat.data as { views: string[] }).views = [];
    const emptyLeaf = { type: "leaf", size: 100, data: { id: "x", views: [] } };
    s.grid.root.data = [
      metrics,
      chat,
      { type: "branch", size: feed.size, data: [{ ...feed, size: 400 }, emptyLeaf] },
    ] as typeof s.grid.root.data;
    const out = fromDockview(s, layout, "desktop");
    expect(out.contexts.desktop?.root).toEqual({
      split: "row",
      children: [
        { size: 0.5, tabs: ["metrics-1"] },
        { size: 0.5, tabs: ["feed-1"] },
      ],
    });
  });

  test("round-trips every context of the BRIEF example", () => {
    const layout = gaming();
    expect(roundTrip(layout, "desktop")).toEqual(layout);
    expect(roundTrip(layout, "dock")).toEqual(layout);
  });

  test("round-trips nested splits and floating groups", () => {
    const layout = gaming();
    layout.contexts.desktop = {
      root: {
        split: "row",
        children: [
          {
            size: 0.3,
            split: "column",
            children: [
              { size: 0.4, tabs: ["metrics-1"] },
              { size: 0.6, tabs: ["feed-1"] },
            ],
          },
          { size: 0.7, tabs: ["chat-1"] },
        ],
      },
      floating: [{ tabs: ["feed-1"], box: { x: 0.1, y: 0.25, width: 0.3, height: 0.5 } }],
    };
    expect(roundTrip(layout, "desktop")).toEqual(layout);
  });

  test("a single tab group at the root round-trips", () => {
    const layout = gaming();
    layout.contexts.desktop = {
      root: { tabs: ["chat-1", "feed-1"], active: "feed-1" },
      floating: [],
    };
    expect(roundTrip(layout, "desktop")).toEqual(layout);
  });

  test("saving a fallback context creates it without touching the others", () => {
    const layout = gaming();
    const next = roundTrip(layout, "mobile");
    expect(next.contexts.mobile).toEqual(contextLayout(layout, "mobile"));
    expect(next.contexts.desktop).toEqual(layout.contexts.desktop);
    expect(next.contexts.dock).toEqual(layout.contexts.dock);
  });

  test("removing a panel drops the instance only when no context uses it", () => {
    const layout = gaming();
    const s = toDockview(layout, "dock", SIZE, lookup);
    // Simulate the user removing "metrics-1" and "feed-1" from the dock.
    s.grid.root = (s.grid.root.data as (typeof s.grid.root)[])[1] as typeof s.grid.root;
    (s.grid.root.data as { views: string[] }).views = ["chat-1"];
    s.grid.orientation = Orientation.VERTICAL;
    delete s.panels["metrics-1"];
    delete s.panels["feed-1"];
    const next = fromDockview(s, layout, "dock");
    expect(next.contexts.dock?.root).toEqual({ tabs: ["chat-1"] });
    // Still used on desktop.
    expect(Object.keys(next.widgets).sort()).toEqual(["chat-1", "feed-1", "metrics-1"]);

    // Once desktop no longer uses them either, the instances go away.
    const chatOnly = { ...layout, contexts: { desktop: { root: { tabs: ["chat-1"] } } } };
    expect(Object.keys(fromDockview(s, chatOnly, "dock").widgets)).toEqual(["chat-1"]);
  });

  test("removing every panel saves an empty root, not the last tree (#385)", () => {
    const layout = gaming();
    const s = toDockview(layout, "desktop", SIZE, lookup);
    s.grid.root.data = [];
    s.panels = {};
    const next = fromDockview(s, layout, "desktop");
    expect(next.contexts.desktop.root).toEqual({ tabs: [] });
    // The dock context keeps its own tree, so its instances stay.
    expect(Object.keys(next.widgets).sort()).toEqual(["chat-1", "feed-1", "metrics-1"]);
    // An empty root loads as a grid without groups (dockview's watermark) and round-trips.
    const empty: Layout = {
      ...layout,
      widgets: {},
      contexts: { desktop: { root: { tabs: [] }, floating: [] } },
    };
    expect(toDockview(empty, "desktop", SIZE, lookup).grid.root.data).toEqual([]);
    expect(roundTrip(empty, "desktop")).toEqual(empty);
  });

  test("pop-out groups are saved as floating groups", () => {
    const layout = gaming();
    const s = toDockview(layout, "desktop", SIZE, lookup);
    s.popoutGroups = [{ data: { id: "p", views: ["feed-1"] }, position: null }];
    const next = fromDockview(s, layout, "desktop");
    expect(next.contexts.desktop.floating).toEqual([
      { tabs: ["feed-1"], box: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } },
    ]);
  });
});

describe("resolveContext", () => {
  test("the ?view parameter wins", () => {
    expect(resolveContext("?view=dock", 1920)).toBe("dock");
    expect(resolveContext("?view=mobile", 1920)).toBe("mobile");
    expect(resolveContext("?view=desktop", 320)).toBe("desktop");
  });

  test("width is only a fallback", () => {
    expect(resolveContext("", 1280)).toBe("desktop");
    expect(resolveContext("?view=bogus", 390)).toBe("mobile");
  });
});

describe("adding instances (#39)", () => {
  test("a new instance gets the next free <name>-<n> id and empty settings", () => {
    const { layout, id } = addInstance(gaming(), "core.chat");
    expect(id).toBe("chat-2");
    expect(layout.widgets[id]).toEqual({ widget: "core.chat", settings: {} });
    expect(addInstance(gaming(), "community.goal-bar").id).toBe("goal-bar-1");
  });

  test("only instances placed in no context are unplaced", () => {
    const g = gaming();
    expect(unplacedInstances(g)).toEqual([]);
    const { layout, id } = addInstance(g, "core.chat");
    expect(unplacedInstances(layout)).toEqual([id]);
  });
});
