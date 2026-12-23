// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { ErrorList, ErrorText } from "@hypedesk/ui";
import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";

test("an error is announced as an alert, alone or as a list under its title", () => {
  const { unmount } = render(<ErrorText>Failed</ErrorText>);
  expect(screen.getByRole("alert").textContent).toBe("Failed");
  unmount();
  render(<ErrorList title="Invalid" items={["a is required", "b is too long"]} />);
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toContain("Invalid");
  expect(
    within(alert)
      .getAllByRole("listitem")
      .map((li) => li.textContent),
  ).toEqual(["a is required", "b is too long"]);
});
