// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { EmptyState } from "@hypedesk/ui";
import { render } from "@testing-library/react";
import { expect, test } from "vitest";

test("a muted message, with an optional icon and a replaceable class", () => {
  const { container, rerender } = render(<EmptyState>Nothing yet</EmptyState>);
  expect(container.innerHTML).toBe('<p class="hd-muted">Nothing yet</p>');
  rerender(
    <EmptyState icon={<svg />} className="hd-chat-empty">
      Nothing yet
    </EmptyState>,
  );
  expect(container.innerHTML).toBe('<p class="hd-chat-empty"><svg></svg>Nothing yet</p>');
});
