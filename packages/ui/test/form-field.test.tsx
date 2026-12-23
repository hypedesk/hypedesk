// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { FormField } from "@hypedesk/ui";
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

test("a field labels its control and describes it with its hint and error", () => {
  render(
    <FormField label="Title" hint="Shown on the stream" error="Required">
      {(a11y) => <input {...a11y} />}
    </FormField>,
  );
  const input = screen.getByLabelText("Title");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByRole("textbox", { description: "Shown on the stream Required" })).toBe(input);
});

test("an inline field is labelled by its label", () => {
  render(
    <FormField id="c" label="Enabled" inline>
      {(a11y) => <input {...a11y} type="checkbox" />}
    </FormField>,
  );
  expect(screen.getByRole("checkbox", { name: "Enabled" })).toBeTruthy();
});

test("a group is a fieldset with a legend that carries the hint and error", () => {
  render(
    <FormField id="g" label="Platforms" group hint="Pick some" error="Pick one">
      {() => <input type="checkbox" aria-label="Twitch" />}
    </FormField>,
  );
  const group = screen.getByRole("group", { name: "Platforms" });
  expect(group.getAttribute("aria-invalid")).toBe("true");
  expect(group.getAttribute("aria-describedby")).toBe("g-hint g-error");
});
