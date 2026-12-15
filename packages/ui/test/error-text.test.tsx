// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { ErrorList, ErrorText } from "@hypedesk/ui";
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

test("an error is an alert with the error style, as the element asked for", () => {
  render(<ErrorText>Failed</ErrorText>);
  expect(screen.getByRole("alert").outerHTML).toBe('<p role="alert" class="hd-error">Failed</p>');
  render(
    <ErrorText as="span" className="hd-x">
      Bad
    </ErrorText>,
  );
  expect(screen.getByText("Bad").outerHTML).toBe(
    '<span role="alert" class="hd-x hd-error">Bad</span>',
  );
});

test("an error list is one alert with its title and every item", () => {
  render(<ErrorList title="Invalid" items={["a is required", "b is too long"]} />);
  const alert = screen.getByRole("alert");
  expect(alert.querySelector("p")?.textContent).toBe("Invalid");
  expect([...alert.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
    "a is required",
    "b is too long",
  ]);
});
