// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// The small shared controls (#478): CopyableCode, ToggleChip and InlineRename.
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { CopyableCode } from "../../src/components/action.tsx";
import { InlineRename } from "../../src/components/InlineRename.tsx";
import { ToggleChip } from "../../src/components/ToggleChip.tsx";
import { settle, stubClipboard } from "../support/helpers.ts";

test("CopyableCode shows the value in <code id> and, without a clipboard, selects it", async () => {
  stubClipboard(undefined as unknown as Clipboard);
  render(
    <CopyableCode id="hd-x" text="http://x/" code={{ className: "c", title: "t" }}>
      Copy
    </CopyableCode>,
  );
  const code = document.getElementById("hd-x");
  expect(code?.tagName).toBe("CODE");
  expect(code?.textContent).toBe("http://x/");
  expect(code?.className).toBe("c");
  fireEvent.click(screen.getByRole("button", { name: "Copy" }));
  await settle();
  expect(getSelection()?.toString()).toBe("http://x/");
});

test("ToggleChip is a button with aria-pressed", () => {
  const onClick = vi.fn();
  const { rerender } = render(
    <ToggleChip pressed={false} onClick={onClick}>
      Twitch
    </ToggleChip>,
  );
  const chip = screen.getByRole("button", { name: "Twitch" });
  expect(chip.getAttribute("type")).toBe("button");
  expect(chip.getAttribute("aria-pressed")).toBe("false");
  expect(chip.className).toBe("hd-chip");
  fireEvent.click(chip);
  expect(onClick).toHaveBeenCalledOnce();
  rerender(<ToggleChip pressed>Twitch</ToggleChip>);
  expect(chip.getAttribute("aria-pressed")).toBe("true");
});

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
  expect(input.maxLength).toBe(10);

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
