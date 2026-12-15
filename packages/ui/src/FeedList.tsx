// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react";
import { EmptyState } from "./EmptyState.tsx";

/**
 * A scrolling feed panel reachable by keyboard (WCAG 2.1.1). While `empty` is set, it shows that
 * message instead of `children`; `header` stays above both.
 */
export function FeedList({
  label,
  empty,
  header,
  role,
  className,
  children,
}: {
  label: string;
  empty?: ReactNode;
  header?: ReactNode;
  role?: "log";
  className: string;
  children?: ReactNode;
}) {
  return (
    <section className={`hd-feed ${className}`} role={role} aria-label={label} tabIndex={0}>
      {header}
      {empty ? <EmptyState className="hd-muted hd-feed-empty">{empty}</EmptyState> : children}
    </section>
  );
}
