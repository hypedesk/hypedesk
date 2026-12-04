// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import "../src/i18n.ts";
import { Coachmarks } from "../src/Coachmarks.tsx";

const frame = () => act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));

function Page({ onClose }: { onClose(): void }) {
  const [edit, setEdit] = useState(false);
  return (
    <>
      <button type="button" data-coachmark="layout">
        Layout
      </button>
      <button type="button" data-coachmark="edit">
        Edit
      </button>
      {edit && <aside data-coachmark="add-widget">Catalog</aside>}
      <Coachmarks
        steps={[
          { id: "layout" },
          { id: "edit" },
          { id: "add", target: "add-widget", enter: () => setEdit(true) },
          { id: "moderation" },
        ]}
        onClose={onClose}
      />
    </>
  );
}

test("walks the steps on the real UI, skipping targets that are not there", async () => {
  const onClose = vi.fn();
  render(<Page onClose={onClose} />);
  await frame();
  // Moderation has no target on the page, so the tour has three stops.
  expect(screen.getByRole("dialog", { name: /Switch layouts/ })).toBeTruthy();
  expect(screen.getByText("1 / 3")).toBeTruthy();
  expect(screen.getByText("Layout").classList.contains("hd-coachmark-target")).toBe(true);
  expect(document.activeElement?.textContent).toBe("Next");

  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await frame();
  expect(screen.getByRole("dialog", { name: /Customize everything/ })).toBeTruthy();
  expect(screen.getByText("Layout").classList.contains("hd-coachmark-target")).toBe(false);

  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await frame();
  // Entering the step opened the catalog it points at.
  expect(screen.getByText("Catalog").classList.contains("hd-coachmark-target")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("Escape and Skip tour close it", async () => {
  const onClose = vi.fn();
  render(<Page onClose={onClose} />);
  await frame();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Skip tour" }));
  expect(onClose).toHaveBeenCalledTimes(2);
});
