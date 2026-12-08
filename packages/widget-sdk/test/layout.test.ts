// SPDX-License-Identifier: MIT
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { LAYOUT_SCHEMA_URL, layoutJsonSchema, validateLayout } from "../src/layout.ts";

// The example from BRIEF §5 "Layouts".
const brief = {
  $schema: LAYOUT_SCHEMA_URL,
  name: "Gaming",
  widgets: {
    "chat-1": {
      widget: "core.chat",
      settings: { platforms: ["twitch", "kick", "tiktok"], showTimestamps: false },
    },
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
    },
  },
};

const errors = (input: unknown) => {
  const r = validateLayout(input);
  return r.ok ? [] : r.errors;
};
const withDesktop = (desktop: unknown) => ({ ...brief, contexts: { desktop } });

test("schemas/layout.schema.json is up to date (run `bun run --filter @hypedesk/widget-sdk schema`)", () => {
  const onDisk = readFileSync(
    join(import.meta.dirname, "../../../schemas/layout.schema.json"), // boundary-ok: checks the committed root schemas/ folder is current
    "utf8",
  );
  expect(onDisk).toBe(layoutJsonSchema());
  expect(JSON.parse(onDisk).required).toEqual(["name", "widgets", "contexts"]);
});

test("the brief's example is valid, from a JSON string too", () => {
  expect(validateLayout(brief).ok).toBe(true);
  const r = validateLayout(JSON.stringify(brief));
  expect(r.ok && r.layout.contexts.dock?.root).toEqual(brief.contexts.dock.root);
});

test("a single tab group at the root and floating groups are valid", () => {
  const ok = withDesktop({
    root: { tabs: ["chat-1"] },
    floating: [{ tabs: ["feed-1"], box: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } }],
  });
  expect(errors(ok)).toEqual([]);
});

test("invalid JSON and wrong shapes give path: message errors", () => {
  expect(errors("{nope")[0]).toMatch(/^invalid JSON: /);
  expect(errors({ ...brief, name: "" })).toEqual([expect.stringMatching(/^name: /)]);
  expect(errors({ ...brief, contexts: { dock: brief.contexts.dock } })).toEqual([
    expect.stringMatching(/^contexts\.desktop: /),
  ]);
  expect(errors({ ...brief, extra: 1 })).toEqual([expect.stringMatching(/^\(root\): .*extra/)]);
  expect(errors({ ...brief, contexts: { ...brief.contexts, tv: brief.contexts.dock } })).toEqual([
    expect.stringMatching(/^contexts: .*tv/),
  ]);
});

test("references, duplicates, active tab, sizes and boxes are checked", () => {
  expect(errors(withDesktop({ root: { tabs: ["ghost-1"] } }))).toEqual([
    'contexts.desktop.root.tabs.0: instance "ghost-1" is not in widgets',
  ]);
  expect(errors(withDesktop({ root: { tabs: [] } }))).toEqual([
    expect.stringMatching(/^contexts\.desktop\.root\.tabs: /),
  ]);
  expect(errors(withDesktop({ root: { tabs: ["chat-1"], active: "feed-1" } }))).toEqual([
    'contexts.desktop.root.active: "feed-1" is not one of the group\'s tabs',
  ]);
  const twice = withDesktop({
    root: { split: "row", children: [{ tabs: ["chat-1"] }, { size: 0.5, tabs: ["chat-1"] }] },
  });
  expect(errors(twice)).toEqual([
    'contexts.desktop.root.children.1.tabs.0: instance "chat-1" is placed twice in this context',
  ]);
  expect(
    errors(withDesktop({ root: { split: "row", children: [{ size: 1.5, tabs: ["chat-1"] }] } })),
  ).toEqual([expect.stringMatching(/^contexts\.desktop\.root\.children\.0\.size: /)]);
  expect(
    errors(
      withDesktop({
        root: { tabs: ["chat-1"] },
        floating: [{ tabs: ["feed-1"], box: { x: -1, y: 0, width: 1, height: 1 } }],
      }),
    ),
  ).toEqual([expect.stringMatching(/^contexts\.desktop\.floating\.0\.box\.x: /)]);
});

test("the same instance may appear in different contexts", () => {
  expect(errors(brief)).toEqual([]);
});
