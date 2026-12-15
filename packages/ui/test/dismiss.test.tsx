// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// useDismiss, trapFocus, Modal and SidePanel (#342, #475).
import { Modal, SidePanel, trapFocus, useDismiss } from "@hypedesk/ui";
import { fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { expect, test, vi } from "vitest";

const pressEscape = () =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

/** An "Open" button that shows `surface` until it calls its `close`. */
function Opener({ surface }: { surface: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && surface(() => setOpen(false))}
    </>
  );
}
/** Clicks the last "Open" button with focus on it, as a keyboard user would. */
const openFrom = () => {
  const button = screen.getAllByRole("button", { name: "Open" }).at(-1) as HTMLElement;
  button.focus();
  fireEvent.click(button);
  return button;
};

function Surface({ name, onClose }: { name: string; onClose(): void }) {
  useDismiss(onClose);
  return (
    <div role="dialog" aria-label={name}>
      <button type="button">{`Inside ${name}`}</button>
    </div>
  );
}

test("Escape closes only the innermost surface, and focus goes back to each opener", () => {
  render(
    <Opener
      surface={(close) => (
        <>
          <Surface name="outer" onClose={close} />
          <Opener surface={(closeInner) => <Surface name="inner" onClose={closeInner} />} />
        </>
      )}
    />,
  );
  const outerOpener = openFrom();
  const innerOpener = openFrom();
  screen.getByRole("button", { name: "Inside inner" }).focus();
  pressEscape();
  expect(screen.queryByRole("dialog", { name: "inner" })).toBeNull();
  expect(screen.getByRole("dialog", { name: "outer" })).toBeTruthy();
  expect(document.activeElement).toBe(innerOpener);
  pressEscape();
  expect(screen.queryByRole("dialog", { name: "outer" })).toBeNull();
  expect(document.activeElement).toBe(outerOpener);
});

const handled = vi.fn();
/** A field that handles Escape itself, like the layout rename box. */
function OwnEscape() {
  useDismiss(handled);
  return <input aria-label="field" onKeyDown={(e) => e.key === "Escape" && e.preventDefault()} />;
}

test("an Escape something inside already handled does not close the surface", () => {
  render(<OwnEscape />);
  screen.getByRole("textbox").focus();
  pressEscape();
  expect(handled).not.toHaveBeenCalled();
});

test("trapFocus: Tab and Shift+Tab wrap at the edges, and only there", () => {
  render(
    <div role="dialog" onKeyDown={trapFocus}>
      <button type="button">first</button>
      <button type="button" disabled>
        off
      </button>
      <button type="button">last</button>
    </div>,
  );
  const [first, , last] = screen.getAllByRole("button") as HTMLElement[];
  last?.focus();
  fireEvent.keyDown(last as HTMLElement, { key: "Tab" });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first as HTMLElement, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(last);
  // In the middle the browser moves focus itself.
  first?.focus();
  const middle = fireEvent.keyDown(first as HTMLElement, { key: "Tab" });
  expect(middle).toBe(true);
});

test("Modal: named by its title, focus inside on open, × and Escape close, focus goes back", () => {
  render(
    <Opener
      surface={(close) => (
        <Modal
          title="Import"
          onClose={close}
          closeLabel="Close"
          footer={<button type="button">Ok</button>}
        >
          <p className="hd-modal-body">Body</p>
        </Modal>
      )}
    />,
  );
  const opener = openFrom();
  const dialog = screen.getByRole("dialog", { name: "Import" });
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(dialog.className).toBe("hd-modal");
  expect(dialog.parentElement?.className).toBe("hd-modal-backdrop");
  const close = screen.getByRole("button", { name: "Close" });
  expect(document.activeElement).toBe(close);
  // Tab from the last control wraps to the ×.
  const ok = screen.getByRole("button", { name: "Ok" });
  ok.focus();
  fireEvent.keyDown(ok, { key: "Tab" });
  expect(document.activeElement).toBe(close);
  pressEscape();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(opener);
  openFrom();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("Modal: a focused control stays focused; no × without closeLabel; fullscreen has no chrome", () => {
  render(
    <Modal
      fullscreen
      className="hd-editor"
      role="alertdialog"
      aria-label="Editor"
      onClose={() => {}}
    >
      <button type="button">a</button>
      {/* biome-ignore lint/a11y/noAutofocus: the caller's own focus, which Modal must keep */}
      <button type="button" autoFocus>
        b
      </button>
    </Modal>,
  );
  const dialog = screen.getByRole("alertdialog", { name: "Editor" });
  expect(dialog.className).toBe("hd-editor");
  expect(dialog.parentElement?.className).not.toBe("hd-modal-backdrop");
  expect(document.activeElement?.textContent).toBe("b");
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
});

test("SidePanel: titled aside, × only with closeLabel, Escape closes", () => {
  const onClose = vi.fn();
  const { rerender } = render(
    <SidePanel title="Add widget" onClose={onClose} closeLabel="Close" data-coachmark="add">
      <input aria-label="search" />
    </SidePanel>,
  );
  const panel = screen.getByRole("complementary", { name: "Add widget" });
  expect(panel.getAttribute("data-coachmark")).toBe("add");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  screen.getByRole("textbox").focus();
  pressEscape();
  expect(onClose).toHaveBeenCalledTimes(2);
  rerender(
    <SidePanel title="Add widget" onClose={onClose}>
      x
    </SidePanel>,
  );
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
});
