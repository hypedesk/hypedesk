// SPDX-License-Identifier: AGPL-3.0-only
import type { ConnectionStatus, Platform } from "@hypedesk/shared";

/**
 * A small colored dot: a connection status, a platform, or live (red) versus off (gray). Its color
 * is an accent only, so it always sits next to a name or a number (BRIEF §6). Without props it is gray.
 */
export function StatusDot({
  status,
  platform,
  live,
}: {
  status?: ConnectionStatus | "off";
  platform?: Platform;
  live?: boolean;
}) {
  const tone = status ?? platform ?? (live === undefined ? undefined : live ? "live" : "off");
  return <span className={tone ? `hd-dot hd-dot-${tone}` : "hd-dot"} aria-hidden="true" />;
}
