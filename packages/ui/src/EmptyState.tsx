// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react";

/** The message shown in place of an empty list. `className` replaces the default muted style. */
export function EmptyState({
  icon,
  className = "hd-muted",
  children,
}: {
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <p className={className}>
      {icon}
      {children}
    </p>
  );
}
