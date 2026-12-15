// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react";

/** A small bordered tag next to a title, such as "Official" or "Unsaved". */
export function Badge({ children }: { children: ReactNode }) {
  return <span className="hd-badge">{children}</span>;
}
