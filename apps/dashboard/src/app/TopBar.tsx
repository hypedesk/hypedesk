// SPDX-License-Identifier: AGPL-3.0-only
// App chrome (#133): top bar (viewers, uptime, recording; layout and edit on Panel). Data comes from the
// same host hooks widgets use.
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { GridIcon, PencilIcon } from "../components/icons.tsx";
import { ViewerStats } from "../components/ViewerStats.tsx";
import type { ContextName } from "../features/panel/layouts/layout.ts";
import { RecordingBadge } from "../features/settings/RecordSession.tsx";
import type { ViewerMode } from "../lib/viewer-metrics.ts";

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
  const { t } = useTranslation();
  const compact = props.context !== "desktop";
  const editLabel = props.editMode ? t("doneEditing") : t("editLayout");

  return (
    <header className="hd-topbar">
      <div className="hd-brand">
        <GridIcon />
        {compact ? t("brandShort") : t("brand")}
      </div>
      <ViewerStats compact={compact} unified={props.viewerMode === "unified"} />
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
