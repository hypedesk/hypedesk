// SPDX-License-Identifier: AGPL-3.0-only
import { type HTMLAttributes, type ReactNode, useId } from "react";

/** The props a field's control spreads: its id, and the hint and error that describe it. */
export interface FieldControlProps {
  id: string;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
}

/** Links a field's hint and error to its control with `aria-describedby`. `id` defaults to a new one. */
export function useFieldA11y({
  id,
  hint,
  error,
}: {
  id?: string;
  hint?: ReactNode;
  error?: ReactNode;
}) {
  const auto = useId();
  const base = id ?? auto;
  const hintId = hint ? `${base}-hint` : undefined;
  const errorId = error ? `${base}-error` : undefined;
  const control: FieldControlProps = {
    id: base,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": [hintId, errorId].filter(Boolean).join(" ") || undefined,
  };
  return { hintId, errorId, control };
}

export interface FormFieldProps
  extends Omit<HTMLAttributes<HTMLElement>, "children" | "id" | "className"> {
  id?: string;
  /** Omitted when the control names itself, such as a button. */
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** The control before its label, on one line: a checkbox. */
  inline?: boolean;
  /** Several controls: a fieldset with a legend, which the hint and error describe. */
  group?: boolean;
  /** Renders the control, given the props that label and describe it. */
  children(control: FieldControlProps): ReactNode;
}

/** A form row: label, control, hint and error, linked for screen readers. */
export function FormField({
  id,
  label,
  hint,
  error,
  inline,
  group,
  children,
  ...rest
}: FormFieldProps) {
  const { hintId, errorId, control } = useFieldA11y({ id, hint, error });
  const className = inline ? "hd-form-field hd-check" : "hd-form-field";
  const tail = (
    <>
      {hint && (
        <p id={hintId} className="hd-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="hd-error">
          {error}
        </p>
      )}
    </>
  );
  if (group) {
    return (
      <fieldset
        {...rest}
        className={className}
        aria-invalid={control["aria-invalid"]}
        aria-describedby={control["aria-describedby"]}
      >
        <legend>{label}</legend>
        {children(control)}
        {tail}
      </fieldset>
    );
  }
  const labelEl = label !== undefined && <label htmlFor={control.id}>{label}</label>;
  return (
    <div {...rest} className={className}>
      {inline ? (
        <>
          {children(control)}
          {labelEl}
        </>
      ) : (
        <>
          {labelEl}
          {children(control)}
        </>
      )}
      {tail}
    </div>
  );
}
