// SPDX-License-Identifier: AGPL-3.0-only
// Viewer metrics from ViewerStats (#140, #44): one source for the top bar, the viewer metrics
// widget and the session start top gifters counts from.
import { useViewerStats, type ViewerStats } from "@hypedesk/widget-sdk";
import { useEffect, useState } from "react";

const PLATFORMS = ["twitch", "kick", "tiktok", "youtube"] as const;

/** The earliest `startedAt` among live platforms; undefined when none reports one. */
export function streamStart(stats: readonly ViewerStats[]): number | undefined {
  const starts = stats.flatMap((s) => (s.startedAt === undefined ? [] : [s.startedAt]));
  return starts.length ? Math.min(...starts) : undefined;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** HH:MM:SS since `start`, ticking every second; null without a start. */
function useUptime(start: number | undefined): string | null {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (start === undefined) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [start]);
  if (start === undefined) return null;
  const s = Math.max(0, Math.floor((now - start) / 1000));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}

/** Stats of each reporting platform in a fixed order, their total (null before any) and uptime. */
export function useViewerMetrics() {
  const stats = useViewerStats();
  return {
    byPlatform: PLATFORMS.flatMap((p) => stats.filter((s) => s.platform === p)),
    total: stats.length ? stats.reduce((sum, s) => sum + s.viewers, 0) : null,
    uptime: useUptime(streamStart(stats)),
  };
}
