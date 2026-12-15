// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { checkCss, findSpacingPx, selectors } from "../check-css.ts";

describe("findSpacingPx", () => {
  it.each([
    "gap: 8px;",
    "  padding: 0 6px;",
    "margin-top: 2px;",
    "padding-inline: calc(var(--spacing) * 2) 5px;",
    "margin: -5px 0 0;",
  ])("flags %s", (css) => {
    expect(findSpacingPx(css)).toHaveLength(1);
  });

  it.each([
    "gap: calc(var(--spacing) * 2);",
    "padding: 0;",
    "margin: 1px;",
    "border: 1px solid var(--color-border-default);",
    "width: 12px;",
    "row-gap: 0.5rem;",
    "letter-spacing: 2px;",
  ])("passes %s", (css) => {
    expect(findSpacingPx(css)).toEqual([]);
  });
});

describe("selectors", () => {
  it("lists class selectors of rules, nested ones included", () => {
    const css = `/* .hd-comment { */
.hd-a, .hd-b:hover { color: red; }
@media (max-width: 600px) { .hd-a  .hd-c { gap: 0; } }
@keyframes spin { from { opacity: 0; } }
button { margin: 0; }`;
    expect(selectors(css)).toEqual([".hd-a", ".hd-b:hover", ".hd-a .hd-c"]);
  });
});

describe("checkCss", () => {
  const files: Record<string, string> = {
    "apps/dashboard/src/features/panel/widgets/goals/goals.css": ".hd-goals { gap: 8px; }",
    "apps/dashboard/src/app/shell.css": ".hd-shell { padding: 4px; }\n.hd-goals { color: x; }",
    "widgets/goals/widget.css": ".hd-goals { gap: 8px; }",
  };
  const { errors, warnings } = checkCss(Object.keys(files), (path) => files[path] ?? "");

  it("fails px spacing in widget CSS and warns elsewhere in the dashboard", () => {
    expect(errors).toContainEqual(expect.stringContaining('goals.css:1: "gap: 8px"'));
    expect(warnings).toEqual([expect.stringContaining('shell.css:1: "padding: 4px"')]);
  });

  it("fails a selector defined in two dashboard CSS files", () => {
    expect(errors).toContainEqual(
      'apps/dashboard/src/app/shell.css: ".hd-goals" is also defined in apps/dashboard/src/features/panel/widgets/goals/goals.css',
    );
    expect(errors).toHaveLength(2);
  });
});
