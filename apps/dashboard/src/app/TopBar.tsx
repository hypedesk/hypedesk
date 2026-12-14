// SPDX-License-Identifier: AGPL-3.0-only
// App chrome (#133): top bar (viewers, uptime, recording; layout and edit on Panel). Data comes from the
// same host hooks widgets use.
import { PlatformIcon } from "@hypedesk/ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { GridIcon, PencilIcon } from "../components/icons.tsx";
import type { ContextName } from "../features/panel/layouts/layout.ts";
import { RecordingBadge } from "../features/settings/RecordSession.tsx";
import { useViewerMetrics, type ViewerMode } from "../lib/viewer-metrics.ts";

export interface TopBarProps {
  context: ContextName;
  /** The layout switcher (#40). */
  layoutSwitcher: ReactNode;
  /** Panel only (BRIEF §6 v26): the layout switcher and Edit show there. */
  panel: boolean;
  editMode: boolean;
  onToggleEdit(): void;
  /** Viewer count per platform or one total (#218); default per platform. */
  viewerMode?: ViewerMode;
}

export function TopBar(props: TopBarProps) {
  const { t, i18n } = useTranslation();
  const { byPlatform, total: viewers, uptime } = useViewerMetrics();
  const compact = props.context !== "desktop";
  const format = new Intl.NumberFormat(i18n.language, {
    ...(compact && { notation: "compact", maximumFractionDigits: 1 }),
  }).format;
  const total = viewers === null ? "—" : format(viewers);
  const editLabel = props.editMode ? t("doneEditing") : t("editLayout");

  return (
    <header className="hd-topbar">
      <div className="hd-brand">
        <GridIcon />
        {compact ? t("brandShort") : t("brand")}
      </div>
      <div className="hd-stat">
        <div className="hd-stat-main">
          <span className="hd-stat-value" title={t("totalViewers")}>
            {total}
          </span>
          {!compact && <span className="hd-stat-label">{t("viewers")}</span>}
        </div>
        {props.viewerMode !== "unified" && (
          <div className="hd-platforms">
            {/* Only platforms that report stats are listed, so none shows a made-up 0. */}
            {byPlatform.map((s) => {
              const name = t(`platforms.${s.platform}`);
              return (
                <span key={s.platform} className={`hd-platform hd-platform-${s.platform}`}>
                  <PlatformIcon platform={s.platform} label={name} />
                  <span className="hd-mono" title={t("platformViewers", { platform: name })}>
                    {format(s.viewers)}
                  </span>
                </span>
              );
            })}
          </div>
        )}
      </div>
      <div className="hd-stat">
        {uptime === null ? (
          <span className="hd-stat-value hd-muted" title={t("uptimeUnavailable")}>
            --:--:--
          </span>
        ) : (
          <span className="hd-stat-value" title={t("uptime")}>
            {uptime}
          </span>
        )}
        {!compact && (
          <span className="hd-stat-label">
            <span className={uptime === null ? "hd-dot hd-dot-off" : "hd-dot hd-dot-live"} />
            {t("uptime")}
          </span>
        )}
      </div>
      <RecordingBadge />
      <div className="hd-spacer" />
      {/* One block, so a narrow dock wraps it whole onto a second row (#159). */}
      <div className="hd-topbar-actions">
        {props.panel && props.layoutSwitcher}
        {props.panel && (
          <button
            type="button"
            className="hd-button hd-button-primary"
            aria-pressed={props.editMode}
            data-coachmark="edit"
            aria-label={editLabel}
            title={editLabel}
            onClick={props.onToggleEdit}
          >
            <PencilIcon />
            {!compact && editLabel}
          </button>
        )}
      </div>
    </header>
  );
}
