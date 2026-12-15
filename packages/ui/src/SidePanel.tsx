// SPDX-License-Identifier: AGPL-3.0-only
// The side panel (add widget, widget settings): a titled <aside>, closed with Escape (#475).
import { type HTMLAttributes, type ReactNode, useId } from "react";
import { useDismiss } from "./dismiss.ts";
import { CloseButton } from "./Modal.tsx";

export interface SidePanelProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title: ReactNode;
  /** Escape closes; with `closeLabel` the header also gets a × button. */
  onClose?: () => void;
  closeLabel?: string;
}

export function SidePanel({ title, onClose, closeLabel, children, ...rest }: SidePanelProps) {
  const id = useId();
  useDismiss(onClose);
  return (
    <aside className="hd-side-panel" aria-labelledby={id} {...rest}>
      <div className="hd-side-panel-header">
        <h2 id={id}>{title}</h2>
        {onClose && closeLabel && <CloseButton label={closeLabel} onClose={onClose} />}
      </div>
      {children}
    </aside>
  );
}
