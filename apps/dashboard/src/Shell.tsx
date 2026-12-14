// SPDX-License-Identifier: AGPL-3.0-only
// App chrome (#133): top bar (viewers, uptime, recording; layout and edit on Panel) and status bar (sources,
// core address, theme). Data comes from the same host hooks widgets use.
import { PlatformIcon } from "@hypedesk/ui";
import { type Message, type Store, useSourceStatus } from "@hypedesk/widget-sdk";
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { ContextName } from "./layout.ts";
import { RecordingBadge } from "./RecordSession.tsx";
import { useViewerMetrics, type ViewerMode } from "./viewer-metrics.ts";

/** A stroked 24×24 SVG icon, shared with the group actions (#382). */
export const Icon = ({ children, size = 16 }: { children: ReactNode; size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
  >
    {children}
  </svg>
);

const GridIcon = () => (
  <Icon size={18}>
    <rect x="3" y="3" width="8" height="8" rx="1" />
    <rect x="13" y="3" width="8" height="8" rx="1" />
    <rect x="3" y="13" width="8" height="8" rx="1" />
    <rect x="13" y="13" width="8" height="8" rx="1" />
  </Icon>
);

const PencilIcon = () => (
  <Icon size={13}>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" />
  </Icon>
);

export const GearIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
  </Icon>
);

export interface TopBarProps {
  context: ContextName;
  /** The layout switcher (#40). */
  layoutSwitcher: ReactNode;
  /** Panel only (BRIEF §6 v26): the layout switcher and Edit show there. */
  panel: boolean;
  editMode: boolean;
  onToggleEdit(): void;
  /** Dock and phone, until the bottom bar (#439): the way to Settings. The rail has it elsewhere. */
  onOpenSettings?(): void;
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
        {props.onOpenSettings && (
          <button
            type="button"
            className="hd-icon-button"
            aria-label={t("settings")}
            title={t("settings")}
            onClick={props.onOpenSettings}
          >
            <GearIcon />
          </button>
        )}
      </div>
    </header>
  );
}

export interface EditBarProps {
  onAddWidget(): void;
  /** Undoes the last layout change (#374). */
  onUndo(): void;
  canUndo: boolean;
  /** Restores the layout from when edit mode started, and leaves it. */
  onDiscard(): void;
  canDiscard: boolean;
  onDone(): void;
}

/**
 * The edit-mode bar (#375): how to edit, and the session's actions. It covers the top bar instead
 * of taking a row from the grid, so entering edit mode never resizes the layout.
 */
export function EditBar(props: EditBarProps) {
  const { t } = useTranslation();
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // The Edit layout toggle that had focus is now covered: focus moves to Done, and back after.
    const had = document.activeElement;
    if (!had || had === document.body || had.closest(".hd-topbar")) done.current?.focus();
    return () => {
      if (document.activeElement && document.activeElement !== document.body) return;
      document.querySelector<HTMLElement>(".hd-topbar [data-coachmark='edit']")?.focus();
    };
  }, []);
  const hint = t("editBar.hint");
  return (
    <fieldset className="hd-edit-bar" aria-label={t("editBar.label")}>
      <p className="hd-edit-bar-hint" title={hint}>
        {hint}
      </p>
      <button
        type="button"
        className="hd-button"
        data-coachmark="add-widget"
        aria-label={t("addWidget")}
        title={t("addWidget")}
        onClick={props.onAddWidget}
      >
        <Icon size={13}>
          <path d="M12 5v14M5 12h14" />
        </Icon>
        <span className="hd-edit-bar-label">{t("addWidget")}</span>
      </button>
      <button
        type="button"
        className="hd-icon-button"
        aria-label={t("layoutHistory.undo")}
        title={`${t("layoutHistory.undo")} (Ctrl/⌘+Z)`}
        disabled={!props.canUndo}
        onClick={props.onUndo}
      >
        <Icon>
          <path d="M9 14L4 9l5-5" />
          <path d="M4 9h10.5a5.5 5.5 0 010 11H11" />
        </Icon>
      </button>
      <button
        type="button"
        className="hd-button"
        title={t("editBar.discardTitle")}
        disabled={!props.canDiscard}
        onClick={props.onDiscard}
      >
        {t("editBar.discard")}
      </button>
      <button
        ref={done}
        type="button"
        className="hd-button hd-button-primary"
        title={`${t("doneEditing")} (Esc)`}
        onClick={props.onDone}
      >
        {t("doneEditing")}
      </button>
    </fieldset>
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
