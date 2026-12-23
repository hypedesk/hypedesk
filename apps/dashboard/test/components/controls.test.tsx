// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// InlineRename (#478): Enter saves, empty cannot save, Escape cancels.
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { InlineRename } from "../../src/components/InlineRename.tsx";
import { settle } from "../support/helpers.ts";

test("InlineRename with buttons: Enter saves through Save, empty cannot save, Escape cancels", async () => {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  render(
    <InlineRename
      label="Name"
      value="Old"
      maxLength={10}
      onSave={onSave}
      onCancel={onCancel}
      buttons={{ save: "Save", cancel: "Cancel" }}
    />,
  );
  const input = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
  expect(document.activeElement).toBe(input);

  fireEvent.change(input, { target: { value: "  " } });
  expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.keyDown(input, { key: "Enter" });
  await settle();
  expect(onSave).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: "New" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await settle();
  expect(onSave).toHaveBeenCalledWith("New");

  const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  input.dispatchEvent(esc);
  expect(esc.defaultPrevented).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onCancel).toHaveBeenCalledTimes(2);
});

test("InlineRename without buttons saves on Enter and on blur", () => {
  const onSave = vi.fn();
  render(
    <InlineRename label="Name" value="Old" maxLength={64} onSave={onSave} onCancel={() => {}} />,
  );
  expect(screen.queryByRole("button")).toBeNull();
  const input = screen.getByRole("textbox", { name: "Name" });
  fireEvent.change(input, { target: { value: "A" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onSave).toHaveBeenLastCalledWith("A");
  fireEvent.change(input, { target: { value: "B" } });
  fireEvent.blur(input);
  expect(onSave).toHaveBeenLastCalledWith("B");
});
