// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import {
  emptyHistory,
  HISTORY_LIMIT,
  record,
  redo,
  undo,
} from "../../../src/features/panel/history.ts";

/** The step's result, failing the test when there is none. */
function must<T>(step: T | undefined): T {
  if (step === undefined) throw new Error("expected a step");
  return step;
}

test("undo returns the previous value and redo the next one", () => {
  let h = record(emptyHistory<string>(), "a");
  h = record(h, "b");
  // Current value is "c".
  const back = undo(h, "c");
  expect(back?.value).toBe("b");
  const back2 = undo(must(back).history, "b");
  expect(back2?.value).toBe("a");
  expect(undo(must(back2).history, "a")).toBeUndefined();
  const fwd = redo(must(back2).history, "a");
  expect(fwd?.value).toBe("b");
  expect(redo(must(fwd).history, "b")?.value).toBe("c");
});

test("a new change after an undo drops the redo branch", () => {
  const h = record(record(emptyHistory<string>(), "a"), "b");
  const back = must(undo(h, "c"));
  const branched = record(back.history, "b");
  expect(redo(branched, "d")).toBeUndefined();
  expect(undo(branched, "d")?.value).toBe("b");
});

test("the stack keeps only the last HISTORY_LIMIT values", () => {
  let h = emptyHistory<number>();
  for (let i = 0; i < HISTORY_LIMIT + 10; i++) h = record(h, i);
  expect(h.past).toHaveLength(HISTORY_LIMIT);
  expect(h.past[0]).toBe(10);
});
