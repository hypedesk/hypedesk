// SPDX-License-Identifier: AGPL-3.0-only
// The overlay editor's draft (BRIEF §6, v25, #411): field values changed but not saved. Changes go
// to the preview session at most once per `delayMs` (sliders and color pickers fire on every move),
// in order and with the latest values. Save writes the instance; Discard goes back to the saved
// values in the form and the preview. #413's handles write through `set` like the form does.
import type { FieldData, Fields } from "@hypedesk/overlay-runtime";
import { checkValue } from "@hypedesk/overlay-runtime";
import { useEffect, useRef, useState } from "react";
import { clampValues } from "./OverlayFieldsForm.tsx";

export const DRAFT_DELAY_MS = 100;

export interface Draft {
  /** The form's values: saved values plus the unsaved changes. */
  values: FieldData;
  /** Something differs from the saved values. */
  dirty: boolean;
  /** Why the preview missed the last change; undefined once it gets one. */
  error: unknown;
  set(name: string, value: unknown): void;
  /** Writes the values (clamped); rejects as `save` does. */
  save(): Promise<void>;
  /** Back to the saved values, in the form and the preview. */
  discard(): Promise<void>;
}

const same = (a: FieldData, b: FieldData) => JSON.stringify(a) === JSON.stringify(b);

export function useDraft({
  fields,
  saved,
  preview,
  save,
  delayMs = DRAFT_DELAY_MS,
}: {
  fields: Fields;
  /** The saved values when the editor opened. */
  saved: FieldData;
  /** Sends values to the preview session; undefined until it is open. */
  preview?: (values: FieldData) => Promise<unknown>;
  save(values: FieldData): Promise<unknown>;
  delayMs?: number;
}): Draft {
  const [baseline, setBaseline] = useState(saved);
  const [values, setValues] = useState(saved);
  const [error, setError] = useState<unknown>();
  const latest = useRef(saved);
  const send = useRef(preview);
  send.current = preview;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  /** Sends after the ones already on their way. Invalid values are not sent: the form shows them. */
  const push = (v: FieldData) => {
    const clamped = clampValues(fields, v);
    const invalid = Object.entries(fields).some(([k, f]) => checkValue(f, clamped[k]));
    const run = queue.current.then(() => (invalid ? undefined : send.current?.(clamped)));
    queue.current = run.then(
      () => setError(undefined),
      (e) => setError(e),
    );
    return run;
  };
  const schedule = () => {
    if (timer.current !== undefined) return;
    timer.current = setTimeout(() => {
      timer.current = undefined;
      // Shown through `error`.
      push(latest.current).catch(() => {});
    }, delayMs);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  // Changes made before the session opened reach it once it does.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the session changes
  useEffect(() => {
    if (preview && !same(latest.current, baseline)) schedule();
  }, [preview]);

  return {
    values,
    dirty: !same(values, baseline),
    error,
    set(name, value) {
      latest.current = { ...latest.current, [name]: value };
      setValues(latest.current);
      schedule();
    },
    async save() {
      const sent = latest.current;
      const clamped = clampValues(fields, sent);
      await save(clamped);
      // Values changed since then stay, as unsaved changes (#517).
      latest.current = Object.fromEntries(
        Object.entries(latest.current).map(([k, v]) => [k, v === sent[k] ? clamped[k] : v]),
      ) as FieldData;
      setValues(latest.current);
      setBaseline(clamped);
    },
    async discard() {
      clearTimeout(timer.current);
      timer.current = undefined;
      latest.current = baseline;
      setValues(baseline);
      await push(baseline);
    },
  };
}
