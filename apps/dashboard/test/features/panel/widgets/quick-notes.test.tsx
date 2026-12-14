// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { resolveSettings } from "@hypedesk/widget-sdk";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { quickNotes } from "../../../../src/features/panel/widgets/quick-notes/index.tsx";
import { setLanguage } from "../../../../src/lib/i18n.ts";

beforeEach(() => {
  vi.useFakeTimers();
  act(() => setLanguage("en"));
});
afterEach(() => vi.useRealTimers());

const mount = (text?: string) => {
  const setSettings = vi.fn();
  const Notes = quickNotes.component;
  const view = render(
    <Notes
      instanceId="notes-1"
      settings={resolveSettings(quickNotes, text === undefined ? {} : { text })}
      setSettings={setSettings}
    />,
  );
  return { setSettings, view, box: screen.getByRole("textbox") };
};

test("shows the saved text of this instance", () => {
  const { box } = mount("raid at 9");
  expect(screen.getByRole("textbox", { name: "Quick notes" })).toBe(box);
  expect((box as HTMLTextAreaElement).value).toBe("raid at 9");
});

test("saves through the settings writer once typing pauses", () => {
  const { setSettings, box } = mount();
  fireEvent.change(box, { target: { value: "a" } });
  fireEvent.change(box, { target: { value: "ab" } });
  act(() => vi.advanceTimersByTime(400));
  expect(setSettings).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(600));
  expect(setSettings).toHaveBeenCalledExactlyOnceWith({ text: "ab" });
});

test("a pending edit is saved when the widget closes", () => {
  const { setSettings, box, view } = mount();
  fireEvent.change(box, { target: { value: "last words" } });
  view.unmount();
  expect(setSettings).toHaveBeenCalledExactlyOnceWith({ text: "last words" });
});

test("the label is translated", () => {
  act(() => setLanguage("es"));
  const { box } = mount();
  expect(box.getAttribute("aria-label")).toBe("Notas rápidas");
});
