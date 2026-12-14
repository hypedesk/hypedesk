// SPDX-License-Identifier: AGPL-3.0-only
// The Panel's activity badge (BRIEF §6 v26, #439): how many interaction events (StreamEvent, not chat
// messages) arrived while another section was shown. Cleared on every section switch, so it counts
// from the moment the user left Panel.
import type { WidgetHost } from "@hypedesk/widget-sdk";
import { useEffect, useEffectEvent, useState } from "react";

export function useAwayEvents(onEvent: WidgetHost["onEvent"], away: boolean): number {
  const [count, setCount] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset whenever Panel is left or shown.
  useEffect(() => setCount(0), [away]);
  // Replays (the history on subscribe, the session on reconnect) are not new.
  const tick = useEffectEvent((replay: boolean) => away && !replay && setCount((c) => c + 1));
  useEffect(() => onEvent((_, d) => tick(d?.replay ?? false)), [onEvent]);
  return count;
}

/** The badge's text: the count, `99+` above 99. */
export const badgeText = (count: number) => (count > 99 ? "99+" : String(count));
