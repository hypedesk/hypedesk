// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { createWidgetRegistry } from "@hypedesk/widget-sdk";
import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { LayoutPreview } from "../../../../src/features/panel/layouts/LayoutManager.tsx";
import { gaming } from "../../../../src/features/panel/layouts/presets.ts";

test("a thumbnail is a hidden, unlabelled sketch that highlights the given widget's group", () => {
  const { container } = render(
    <LayoutPreview
      layout={gaming}
      context="desktop"
      registry={createWidgetRegistry()}
      thumbnail
      highlight="core.chat"
    />,
  );
  const preview = container.firstElementChild as HTMLElement;
  expect(preview.className).toBe("hd-pv hd-pv-thumb");
  expect(preview.getAttribute("aria-hidden")).toBe("true");
  expect(preview.textContent).toBe("");
  const groups = [...preview.querySelectorAll(".hd-pv-group")];
  const highlighted = groups.filter((g) => g.hasAttribute("data-highlight"));
  expect(highlighted).toHaveLength(1);
  expect(groups.length).toBeGreaterThan(1);
});
