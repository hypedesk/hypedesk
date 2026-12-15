// SPDX-License-Identifier: AGPL-3.0-only
// Clock (#65): local time, plus the stream uptime while live (from streamStart).
import { StatusDot } from "@hypedesk/ui";
import { defineWidget, type WidgetProps } from "@hypedesk/widget-sdk";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { useViewerMetrics } from "../../../../lib/viewer-metrics.ts";
import "./clock.css";

const settingsSchema = z.object({
  format: z
    .enum(["24h", "12h"])
    .meta({ title: "Time format", description: "24-hour or 12-hour (AM/PM) clock." }),
  seconds: z.boolean().meta({ title: "Show seconds" }),
  uptime: z.boolean().meta({
    title: "Show stream uptime",
    description: "A second line with how long the stream has been live.",
  }),
});
type Settings = z.infer<typeof settingsSchema>;

/** Local time of `date` in the user's language, 12h or 24h, with or without seconds. */
export function formatTime(
  date: Date,
  s: Pick<Settings, "format" | "seconds">,
  lng: string,
): string {
  return new Intl.DateTimeFormat(lng, {
    hour: s.format === "24h" ? "2-digit" : "numeric",
    minute: "2-digit",
    second: s.seconds ? "2-digit" : undefined,
    hourCycle: s.format === "24h" ? "h23" : "h12",
  }).format(date);
}

function Clock({ settings }: WidgetProps<Settings>) {
  const { t, i18n } = useTranslation();
  const { uptime } = useViewerMetrics();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // ponytail: ticks every second even without seconds shown; align to minutes if CPU matters.
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <section className="hd-clock" aria-label={t("clock.label")}>
      <time className="hd-clock-time" dateTime={now.toISOString()}>
        {formatTime(now, settings, i18n.language)}
      </time>
      {settings.uptime && uptime !== null && (
        <p className="hd-clock-uptime">
          <StatusDot live />
          <span>{t("uptime")}</span>
          <span className="hd-mono">{uptime}</span>
        </p>
      )}
    </section>
  );
}

export const clock = defineWidget<Settings>({
  id: "core.clock",
  name: "Clock",
  description: "Local time and, while live, the stream uptime.",
  icon: "clock",
  category: "utility",
  minSize: { width: 120, height: 60 },
  settingsSchema,
  defaultSettings: { format: "24h", seconds: false, uptime: true },
  component: Clock,
});
