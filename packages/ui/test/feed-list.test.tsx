// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { FeedList } from "@hypedesk/ui";
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

test("a labelled region the keyboard can scroll", () => {
  render(
    <FeedList label="Top gifters" className="hd-top">
      <ol />
    </FeedList>,
  );
  expect(screen.getByRole("region", { name: "Top gifters" }).tabIndex).toBe(0);
});
