// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "../../components/icons.tsx";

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
