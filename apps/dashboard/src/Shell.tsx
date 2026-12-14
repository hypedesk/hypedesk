// SPDX-License-Identifier: AGPL-3.0-only
// App chrome (#133): top bar (viewers, uptime, recording; layout and edit on Panel) and status bar (sources,
// core address, theme). Data comes from the same host hooks widgets use.
import { PlatformIcon } from "@hypedesk/ui";
import { type Message, type Store, useSourceStatus } from "@hypedesk/widget-sdk";
import { type ReactNode, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { GridIcon, PencilIcon } from "./components/icons.tsx";
import type { ContextName } from "./features/panel/layouts/layout.ts";
import { RecordingBadge } from "./features/settings/RecordSession.tsx";
import { useViewerMetrics, type ViewerMode } from "./lib/viewer-metrics.ts";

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

export interface StatusBarProps {
  context: ContextName;
  coreAddress: string;
  themeName: string;
  coreConnected: Store<boolean>;
  /** A failing (or just recovered) layout save (#209), from the layout store. */
  saveMessage?: Message;
  /** Opens (or focuses) the Connection status panel (#200). */
  onOpenConnections(): void;
}

export function StatusBar(props: StatusBarProps) {
  const { t } = useTranslation();
  const sources = useSourceStatus();
  const online = useSyncExternalStore(props.coreConnected.subscribe, props.coreConnected.get);
  const compact = props.context !== "desktop";
  const connected = sources.filter((s) => s.status === "connected").length;

  return (
    <footer className="hd-statusbar">
      {online ? (
        sources.map((s) => {
          const label = t("sourceState", {
            platform: t(`platforms.${s.platform}`),
            kind: t(`sourceKinds.${s.kind}`),
            status: t(`connectionStatus.${s.status}`),
          });
          return (
            <button
              key={s.id}
              type="button"
              className="hd-source"
              title={label}
              aria-label={t("sourceDetails", { source: label })}
              onClick={props.onOpenConnections}
            >
              <span className={`hd-dot hd-dot-${s.status}`} />
              {!compact && label}
            </button>
          );
        })
      ) : (
        <span className="hd-source">
          <span className="hd-dot hd-dot-error" />
          {t("coreOffline")}
        </span>
      )}
      {props.saveMessage && (
        <span className="hd-source" role="status">
          <span
            className={`hd-dot hd-dot-${props.saveMessage.code === "layoutSave.recovered" ? "connected" : "error"}`}
          />
          {t(props.saveMessage.code, props.saveMessage.params ?? {})}
        </span>
      )}
      {compact && online && sources.length > 0 && (
        <span
          className="hd-mono"
          title={t("sourcesSummary.title", { connected, total: sources.length })}
        >
          {t("sourcesSummary.short", { connected, total: sources.length })}
        </span>
      )}
      <div className="hd-spacer" />
      {!compact && (
        <>
          <span className="hd-mono">{t("coreAddress", { address: props.coreAddress })}</span>
          <span>{t("themeName", { name: props.themeName })}</span>
        </>
      )}
    </footer>
  );
}
