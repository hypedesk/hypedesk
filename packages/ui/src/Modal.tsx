// SPDX-License-Identifier: AGPL-3.0-only
// The one modal dialog: backdrop, header with the title and ×, body, footer (#475). Focus moves
// inside on open and Tab stays inside; Escape closes it and focus goes back to the opener.
import { type HTMLAttributes, type ReactNode, useEffect, useId, useRef } from "react";
import { FOCUSABLE, trapFocus, useDismiss } from "./dismiss.ts";

export interface ModalProps extends Omit<HTMLAttributes<HTMLDivElement>, "title" | "role"> {
  /** The header's heading, which also names the dialog. Without it, name it with `aria-label(ledby)`. */
  title?: ReactNode;
  /** Escape closes; with `closeLabel` the header also gets a × button. */
  onClose?: () => void;
  closeLabel?: string;
  role?: "dialog" | "alertdialog";
  footer?: ReactNode;
  /** No backdrop nor modal chrome: the caller lays out the whole screen. */
  fullscreen?: boolean;
}

export function CloseButton({ label, onClose }: { label: string; onClose: () => void }) {
  return (
    <button
      type="button"
      className="hd-icon-button"
      aria-label={label}
      title={label}
      onClick={onClose}
    >
      ×
    </button>
  );
}

export function Modal({
  title,
  onClose,
  closeLabel,
  role = "dialog",
  footer,
  fullscreen,
  className,
  children,
  ...rest
}: ModalProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useDismiss(onClose);
  // After useDismiss saved the opener. A caller that focuses something itself runs after this one.
  useEffect(() => {
    const el = box.current;
    if (el && !el.contains(document.activeElement))
      el.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  }, []);
  const dialog = (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useAriaPropsSupportedByRole: `role` is a dialog role, just not a literal.
    <div
      ref={box}
      role={role}
      aria-modal="true"
      aria-labelledby={title === undefined ? undefined : id}
      {...rest}
      className={fullscreen ? className : className ? `hd-modal ${className}` : "hd-modal"}
      onKeyDown={trapFocus}
    >
      {title !== undefined && (
        <header className="hd-modal-header">
          <h2 id={id}>{title}</h2>
          {onClose && closeLabel && <CloseButton label={closeLabel} onClose={onClose} />}
        </header>
      )}
      {children}
      {footer && <footer className="hd-modal-footer">{footer}</footer>}
    </div>
  );
  return fullscreen ? dialog : <div className="hd-modal-backdrop">{dialog}</div>;
}
