// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { FormField, useFieldA11y } from "@hypedesk/ui";
import { render, renderHook, screen } from "@testing-library/react";
import { expect, test } from "vitest";

test("useFieldA11y links the hint and the error to the control", () => {
  const { result, rerender } = renderHook((p: { hint?: string; error?: string }) =>
    useFieldA11y({ id: "f", ...p }),
  );
  expect(result.current).toEqual({
    hintId: undefined,
    errorId: undefined,
    control: { id: "f", "aria-invalid": undefined, "aria-describedby": undefined },
  });
  rerender({ hint: "Help", error: "Bad" });
  expect(result.current).toEqual({
    hintId: "f-hint",
    errorId: "f-error",
    control: { id: "f", "aria-invalid": true, "aria-describedby": "f-hint f-error" },
  });
});

test("useFieldA11y makes up an id when none is given", () => {
  const { result } = renderHook(() => useFieldA11y({}));
  expect(result.current.control.id).toMatch(/.+/);
});

test("a field labels its control and describes it with its hint and error", () => {
  render(
    <FormField label="Title" hint="Shown on the stream" error="Required">
      {(a11y) => <input {...a11y} />}
    </FormField>,
  );
  const input = screen.getByLabelText("Title");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByRole("textbox", { description: "Shown on the stream Required" })).toBe(input);
  expect(screen.getByText("Required").className).toBe("hd-error");
  expect(input.parentElement?.className).toBe("hd-form-field");
});

test("an inline field puts the control before its label", () => {
  const { container } = render(
    <FormField id="c" label="Enabled" inline>
      {(a11y) => <input {...a11y} type="checkbox" />}
    </FormField>,
  );
  expect(container.innerHTML).toBe(
    '<div class="hd-form-field hd-check"><input id="c" type="checkbox"><label for="c">Enabled</label></div>',
  );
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
