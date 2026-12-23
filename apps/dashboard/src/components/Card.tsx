// SPDX-License-Identifier: AGPL-3.0-only
// One titled group of a section page (#515): heading, optional help and a status on the right.
import { type ReactNode, useId } from "react";

export function Card({
  title,
  hint,
  aside,
  children,
}: {
  /** Left out when the page heading already says it. */
  title?: ReactNode;
  hint?: ReactNode;
  /** Sits at the end of the heading row, e.g. a badge. */
  aside?: ReactNode;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section className="hd-card" aria-labelledby={title ? id : undefined}>
      {(title || hint || aside) && (
        <div className="hd-card-head">
          {title && <h2 id={id}>{title}</h2>}
          {aside}
          {hint && <p className="hd-muted hd-card-hint">{hint}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Whether a secret is stored. Only that comes back from the core, never the value. */
export function SecretBadge({ set, children }: { set: boolean; children: ReactNode }) {
  return <span className={set ? "hd-badge hd-badge-ok" : "hd-badge"}>{children}</span>;
}
