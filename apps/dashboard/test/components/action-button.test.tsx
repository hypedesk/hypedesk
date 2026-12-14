// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// ActionButton (#269): every async action shows pending, then success or the translated error.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ActionButton, CopyButton } from "../../src/components/action.tsx";
import { settle, stubClipboard } from "../support/helpers.ts";

function deferred() {
  let resolve!: (v?: unknown) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("pending: disabled, aria-busy and a spinner; then Done ✓ in a live region, then idle", async () => {
  vi.useFakeTimers();
  try {
    const work = deferred();
    render(<ActionButton onAction={() => work.promise}>Save</ActionButton>);
    const button = screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.querySelector(".hd-spinner")).toBeTruthy();

    await act(async () => work.resolve());
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-busy")).toBe("false");
    expect(screen.getByRole("status").textContent).toBe("Done ✓");

    await act(async () => vi.advanceTimersByTime(3000));
    expect(screen.getByRole("status").textContent).toBe("");
  } finally {
    vi.useRealTimers();
  }
});

test("a rejection or `false` shows the translated error; the next click clears it", async () => {
  const onAction = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(false);
  render(
    <ActionButton
      onAction={onAction}
      errorLabel={(e) => (e instanceof Error ? `Failed: ${e.message}` : "Failed")}
    >
      Test
    </ActionButton>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Test" }));
  await settle();
  expect(screen.getByRole("status").textContent).toBe("Failed: boom");

  fireEvent.click(screen.getByRole("button", { name: "Test" }));
  await settle();
  // `false` is a failure too, with no error object.
  expect(screen.getByRole("status").textContent).toBe("Failed");
  expect(onAction).toHaveBeenCalledTimes(2);
});

test("the default error is translated", async () => {
  render(<ActionButton onAction={() => Promise.reject(new Error("x"))}>Go</ActionButton>);
  fireEvent.click(screen.getByRole("button", { name: "Go" }));
  await settle();
  expect(screen.getByRole("status").textContent).toBe("Something went wrong. Try again.");
});

test("a double click runs the action once", async () => {
  const work = deferred();
  const onAction = vi.fn(() => work.promise);
  render(<ActionButton onAction={onAction}>Once</ActionButton>);
  const button = screen.getByRole("button", { name: "Once" });
  fireEvent.click(button);
  fireEvent.click(button);
  await act(async () => work.resolve());
  expect(onAction).toHaveBeenCalledTimes(1);
});

test("CopyButton says Copied, or selects the text and says how to copy it by hand", async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("no"));
  stubClipboard({ writeText });
  render(
    <>
      <code id="hd-test-url">http://127.0.0.1:4848/</code>
      <CopyButton text="http://127.0.0.1:4848/" target="hd-test-url">
        Copy URL
      </CopyButton>
    </>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Copy URL" }));
  await settle();
  expect(writeText).toHaveBeenCalledWith("http://127.0.0.1:4848/");
  expect(screen.getByRole("status").textContent).toBe("Copied ✓");

  fireEvent.click(screen.getByRole("button", { name: "Copy URL" }));
  await settle();
  expect(screen.getByRole("status").textContent).toContain("press Ctrl+C");
  expect(getSelection()?.toString()).toBe("http://127.0.0.1:4848/");
});

test("CopyButton on a non-secure origin (no navigator.clipboard) fails without throwing", async () => {
  stubClipboard(undefined as unknown as Clipboard);
  render(<CopyButton text="secret-ish">Copy</CopyButton>);
  fireEvent.click(screen.getByRole("button", { name: "Copy" }));
  await settle();
  expect(screen.getByRole("status").textContent).toBe("Could not copy.");
});

test("with `confirm`, cancelling leaves the button idle: no run, no success label (#334)", async () => {
  const ask = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("confirm", ask);
  try {
    const onAction = vi.fn().mockResolvedValue(undefined);
    render(
      <ActionButton confirm="Delete it?" onAction={onAction}>
        Delete
      </ActionButton>,
    );
    const button = screen.getByRole("button", { name: "Delete" });
    fireEvent.click(button);
    await settle();
    expect(ask).toHaveBeenCalledWith("Delete it?");
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.getByRole("status").className).toContain("hd-action-idle");

    fireEvent.click(button);
    await settle();
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toBe("Done ✓");
  } finally {
    vi.unstubAllGlobals();
  }
});

test("`doneLabel={null}` announces nothing on success", async () => {
  render(
    <ActionButton doneLabel={null} onAction={() => Promise.resolve()}>
      Next
    </ActionButton>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await settle();
  expect(screen.getByRole("status").textContent).toBe("");
});
