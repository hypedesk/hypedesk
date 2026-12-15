// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { Badge } from "@hypedesk/ui";
import { render } from "@testing-library/react";
import { expect, test } from "vitest";

test("a badge is a styled span", () => {
  expect(render(<Badge>Official</Badge>).container.innerHTML).toBe(
    '<span class="hd-badge">Official</span>',
  );
});
