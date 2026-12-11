// SPDX-License-Identifier: AGPL-3.0-only
// Feedback for every async action (#269): while `onAction` runs the button is disabled (no double
// submit), shows a spinner and is `aria-busy`; when it ends a live region announces the success label
// for a moment, or the error until the next click. Labels come from the caller, already translated.
// With `confirm`, it asks first; cancelling leaves it idle, so nothing reads "Done ✓" (#334).
import { type ComponentPropsWithRef, type ReactNode, useEffect, useRef, useState } from "react";

export interface ActionButtonProps extends Omit<ComponentPropsWithRef<"button">, "onClick"> {
  /** The work. Failure: it throws, rejects or resolves `false`. */
  onAction: () => unknown;
  /** Shown briefly on success, e.g. "Done ✓". `null`: nothing to announce (e.g. a wizard step). */
  doneLabel: ReactNode;
  /** A translated question asked before running; cancelling leaves the button idle. */
  confirm?: string;
  /** The error shown on failure (`undefined` when `onAction` resolved `false`). `null`: the caller shows it. */
  errorLabel: ReactNode | ((error: unknown) => ReactNode);
  /** How long the success label stays, in ms. */
  doneMs?: number;
}

type State = { kind: "idle" | "pending" | "done" } | { kind: "error"; error: unknown };

export function ActionButton({
  onAction,
  doneLabel,
  errorLabel,
  doneMs = 2000,
  confirm: question,
  disabled,
  className = "",
  type = "button",
  children,
  ...rest
}: ActionButtonProps) {
  const [state, setState] = useState<State>({ kind: "idle" });
  // A ref, not state: two clicks in the same tick both see "idle" in state.
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (state.kind !== "done") return;
    const id = setTimeout(() => setState({ kind: "idle" }), doneMs);
    return () => clearTimeout(id);
  }, [state, doneMs]);

  const run = async () => {
    if (running.current) return;
    if (question !== undefined && !globalThis.confirm(question)) {
      setState({ kind: "idle" });
      return;
    }
    running.current = true;
    setState({ kind: "pending" });
    let next: State;
    try {
      next = (await onAction()) === false ? { kind: "error", error: undefined } : { kind: "done" };
    } catch (error) {
      next = { kind: "error", error };
    }
    running.current = false;
    if (mounted.current) setState(next);
  };

  const pending = state.kind === "pending";
  const message =
    state.kind === "done"
      ? doneLabel
      : state.kind === "error"
        ? typeof errorLabel === "function"
          ? errorLabel(state.error)
          : errorLabel
        : null;
  return (
    <>
      <button
        {...rest}
        type={type}
        className={`${className} hd-action`.trim()}
        disabled={disabled || pending}
        aria-busy={pending}
        onClick={() => void run()}
      >
        {pending && <span className="hd-spinner" aria-hidden="true" />}
        {children}
      </button>
      <span role="status" className={`hd-action-status hd-action-${state.kind}`}>
        {message}
      </span>
    </>
  );
}

/** A placeholder for content still loading from the core; `label` is announced instead. */
export function Skeleton({ label, lines = 3 }: { label: string; lines?: number }) {
  return (
    <div className="hd-skeleton" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: lines }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical, static placeholder lines.
        <span key={i} className="hd-skeleton-line" />
      ))}
    </div>
  );
}
