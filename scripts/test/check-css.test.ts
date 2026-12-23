// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { checkCss } from "../check-css.ts";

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
