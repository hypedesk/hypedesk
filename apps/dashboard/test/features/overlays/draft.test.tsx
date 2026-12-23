// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import type { Fields } from "@hypedesk/overlay-runtime";
import { act, renderHook } from "@testing-library/react";
import { expect, test } from "vitest";
import { useDraft } from "../../../src/features/overlays/draft.ts";

const fields: Fields = {
  title: { type: "text", label: "Title", value: "" },
  size: { type: "number", label: "Size", value: 10 },
};

test("edits made while a save is on its way stay, and stay unsaved (#517)", async () => {
  let done = () => {};
  const { result } = renderHook(() =>
    useDraft({
      fields,
      saved: { title: "x", size: 10 },
      save: () => new Promise<void>((r) => (done = r)),
    }),
  );
  act(() => result.current.set("title", "one"));
  act(() => result.current.set("size", 20));
  let saving: Promise<void> | undefined;
  act(() => {
    saving = result.current.save();
  });
  act(() => result.current.set("title", "one two"));
  await act(async () => {
    done();
    await saving;
  });
  expect(result.current.values).toEqual({ title: "one two", size: 20 });
  expect(result.current.dirty).toBe(true);
  act(() => result.current.set("title", "one"));
  expect(result.current.dirty).toBe(false);
});
