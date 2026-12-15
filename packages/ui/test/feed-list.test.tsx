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
  const region = screen.getByRole("region", { name: "Top gifters" });
  expect(region.className).toBe("hd-feed hd-top");
  expect(region.tabIndex).toBe(0);
});

test("shows the empty message instead of the list, under the header", () => {
  const { rerender } = render(
    <FeedList label="Viewers" className="hd-active" header={<h3>0 viewers</h3>} empty="No one yet">
      <ul data-testid="list" />
    </FeedList>,
  );
  expect(screen.getByText("No one yet").className).toBe("hd-muted hd-feed-empty");
  expect(screen.getByRole("heading").textContent).toBe("0 viewers");
  expect(screen.queryByTestId("list")).toBeNull();
  rerender(
    <FeedList label="Viewers" className="hd-active" header={<h3>1 viewer</h3>}>
      <ul data-testid="list" />
    </FeedList>,
  );
  expect(screen.queryByText("No one yet")).toBeNull();
  expect(screen.getByTestId("list")).toBeTruthy();
});

test("can be a live log", () => {
  render(<FeedList label="Activity" className="hd-activity" role="log" />);
  expect(screen.getByRole("log", { name: "Activity" })).toBeTruthy();
});
