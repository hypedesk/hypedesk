// SPDX-License-Identifier: AGPL-3.0-only
// Viewer metrics (#44): viewers per platform, their total and live uptime, from ViewerStats.
// Styled as the top bar stats of docs/mockups/claude-design/Main.png, for layouts (dock, mobile)
// where the top bar is compact.
import { defineWidget } from "@hypedesk/widget-sdk";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { useViewerMetrics } from "../../../../lib/viewer-metrics.ts";
import "./viewer-metrics.css";

function ViewerMetrics() {
  const { t, i18n } = useTranslation();
  const { byPlatform, total, uptime } = useViewerMetrics();
  const format = new Intl.NumberFormat(i18n.language).format;

  return (
    <section className="hd-metrics" aria-label={t("viewer-metrics.label")}>
      <div className="hd-metrics-block">
        <div className="hd-stat-main">
          <span className="hd-stat-value" title={t("totalViewers")}>
            {total === null ? "—" : format(total)}
          </span>
          <span className="hd-stat-label">{t("viewers")}</span>
        </div>
        <ul className="hd-metrics-platforms" aria-label={t("viewer-metrics.byPlatform")}>
          {byPlatform.map((s) => (
            <li key={s.platform} className="hd-platform">
              <span className={`hd-dot hd-dot-${s.platform}`} />
              {t(`platforms.${s.platform}`)}
              <span
                className="hd-mono"
                title={t("platformViewers", { platform: t(`platforms.${s.platform}`) })}
              >
                {format(s.viewers)}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="hd-metrics-block">
        <span
          className={uptime === null ? "hd-stat-value hd-muted" : "hd-stat-value"}
          title={uptime === null ? t("uptimeUnavailable") : t("uptime")}
        >
          {uptime ?? "--:--:--"}
        </span>
        <span className="hd-stat-label">
          <span className={uptime === null ? "hd-dot hd-dot-off" : "hd-dot hd-dot-live"} />
          {t("uptime")}
        </span>
      </div>
    </section>
  );
}

export const viewerMetrics = defineWidget({
  id: "core.viewer-metrics",
  name: "Viewer metrics",
  description: "Viewers per platform, their total and live uptime.",
  icon: "chart",
  category: "metrics",
  minSize: { width: 160, height: 60 },
  settingsSchema: z.object({}),
  defaultSettings: {},
  component: ViewerMetrics,
});
