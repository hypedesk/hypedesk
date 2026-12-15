// SPDX-License-Identifier: AGPL-3.0-only
// Viewers (total and per platform) and live uptime, shared by the top bar and the viewer-metrics
// widget. `compact`: short numbers ("8.1K") and no labels, for narrow contexts; `unified`: the total
// only, without the per-platform list (#218).
import { PlatformIcon, StatusDot } from "@hypedesk/ui";
import { useTranslation } from "react-i18next";
import { useViewerMetrics } from "../lib/viewer-metrics.ts";

export function ViewerStats({ compact = false, unified = false }) {
  const { t, i18n } = useTranslation();
  const { byPlatform, total, uptime } = useViewerMetrics();
  const format = new Intl.NumberFormat(i18n.language, {
    ...(compact && { notation: "compact", maximumFractionDigits: 1 }),
  }).format;
  return (
    <>
      <div className="hd-stat">
        <div className="hd-stat-main">
          <span className="hd-stat-value" title={t("totalViewers")}>
            {total === null ? "—" : format(total)}
          </span>
          {!compact && <span className="hd-stat-label">{t("viewers")}</span>}
        </div>
        {!unified && (
          // Only platforms that report stats are listed, so none shows a made-up 0.
          <ul className="hd-platforms" aria-label={t("viewer-metrics.byPlatform")}>
            {byPlatform.map((s) => {
              const name = t(`platforms.${s.platform}`);
              return (
                <li key={s.platform} className={`hd-platform hd-platform-${s.platform}`}>
                  <PlatformIcon platform={s.platform} label={name} />
                  <span className="hd-mono" title={t("platformViewers", { platform: name })}>
                    {format(s.viewers)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="hd-stat">
        <span
          className={uptime === null ? "hd-stat-value hd-muted" : "hd-stat-value"}
          title={uptime === null ? t("uptimeUnavailable") : t("uptime")}
        >
          {uptime ?? "--:--:--"}
        </span>
        {!compact && (
          <span className="hd-stat-label">
            <StatusDot live={uptime !== null} />
            {t("uptime")}
          </span>
        )}
      </div>
    </>
  );
}
