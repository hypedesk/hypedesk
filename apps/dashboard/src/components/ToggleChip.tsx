// SPDX-License-Identifier: AGPL-3.0-only
// An on/off chip (#478): a button whose state is `aria-pressed`, styled by `className`.
import type { ButtonHTMLAttributes } from "react";

export function ToggleChip({
  pressed,
  className = "hd-chip",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { pressed: boolean }) {
  return <button type="button" className={className} aria-pressed={pressed} {...props} />;
}
