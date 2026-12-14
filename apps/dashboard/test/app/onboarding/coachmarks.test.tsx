// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import "../../../src/lib/i18n.ts";
import { Coachmarks } from "../../../src/app/onboarding/Coachmarks.tsx";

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

test("the moderation stop finds the user card, before any user is selected", async () => {
  const { WidgetHostProvider, resolveSettings } = await import("@hypedesk/widget-sdk");
  const { fakeHost } = await import("@hypedesk/widget-sdk/testing");
  const { userCard } = await import("../../../src/features/panel/widgets/user-card/index.tsx");
  const Card = userCard.component;
  render(
    <WidgetHostProvider host={fakeHost().host}>
      <Card instanceId="user-1" settings={resolveSettings(userCard, {})} setSettings={() => {}} />
      <Coachmarks steps={[{ id: "moderation" }]} onClose={() => {}} />
    </WidgetHostProvider>,
  );
  await frame();
  expect(screen.getByRole("dialog", { name: /Moderate from the user card/ })).toBeTruthy();
  expect(document.querySelector('[data-coachmark="moderation"]')?.classList).toContain(
    "hd-coachmark-target",
  );
});

test("the rail step sits beside the rail, inside the window (#442)", async () => {
  render(
    <>
      <nav data-coachmark="rail">Rail</nav>
      <Coachmarks steps={[{ id: "rail" }]} onClose={() => {}} />
    </>,
  );
  const rail = screen.getByText("Rail");
  rail.getBoundingClientRect = () =>
    ({
      left: 0,
      right: 200,
      top: 0,
      bottom: innerHeight,
      width: 200,
      height: innerHeight,
    }) as DOMRect;
  await frame();
  const dialog = screen.getByRole("dialog", { name: /Every section in one place/ });
  expect(dialog.style.left).toBe("208px");
});
