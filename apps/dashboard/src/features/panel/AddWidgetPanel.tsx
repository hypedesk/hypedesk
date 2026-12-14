// SPDX-License-Identifier: AGPL-3.0-only
// "Add widget" side panel (BRIEF §5 "Layouts"): the registry's catalog, searchable and filtered by category.
import type { AnyWidgetDefinition } from "@hypedesk/widget-sdk";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDismiss } from "../../components/dismiss.ts";
import { WIDGET_MIME } from "./Dashboard.tsx";
import "../../lib/i18n.ts";
import "./panel.css";

export interface AddWidgetPanelProps {
  widgets: AnyWidgetDefinition[];
  onAdd(widgetId: string): void;
  /** Shows a close button (the dock's overlay, #160). */
  onClose?(): void;
}

/** Lowercase without accents, so "cuantas" finds "Cuántas". */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export function AddWidgetPanel({ widgets, onAdd, onClose }: AddWidgetPanelProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const headingId = useId();
  useDismiss(onClose);

  const categories = [...new Set(widgets.map((w) => w.category))];
  const q = fold(query.trim());
  const shown = widgets.filter(
    (w) =>
      (!category || w.category === category) &&
      fold(`${w.name} ${w.description} ${w.id}`).includes(q),
  );

  const chip = (value: string | null, label: string) => (
    <button
      key={value ?? ""}
      type="button"
      className="hd-chip"
      aria-pressed={category === value}
      onClick={() => setCategory(value)}
    >
      {label}
    </button>
  );

  return (
    <aside className="hd-side-panel" aria-labelledby={headingId} data-coachmark="add-widget">
      <div className="hd-side-panel-header">
        <h2 id={headingId}>{t("addWidget")}</h2>
        {onClose && (
          <button
            type="button"
            className="hd-icon-button"
            aria-label={t("close")}
            title={t("close")}
            onClick={onClose}
          >
            ×
          </button>
        )}
      </div>
      <input
        type="search"
        className="hd-input"
        placeholder={t("searchWidgets")}
        aria-label={t("searchWidgets")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {categories.length > 0 && (
        <fieldset className="hd-chips" aria-label={t("category")}>
          {chip(null, t("categoryAll"))}
          {categories.map((c) => chip(c, t(`categories.${c}`)))}
        </fieldset>
      )}
      {widgets.length === 0 ? (
        <p className="hd-muted">{t("noWidgets")}</p>
      ) : shown.length === 0 ? (
        <p className="hd-muted">{t("noWidgetsMatch", { query })}</p>
      ) : (
        <ul className="hd-catalog">
          {shown.map((w) => (
            // Draggable into the layout (#380); the Add button stays the non-drag way (WCAG 2.5.7).
            <li
              key={w.id}
              className="hd-catalog-item"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(WIDGET_MIME, w.id);
                e.dataTransfer.effectAllowed = "copy";
              }}
            >
              <div>
                <h3>{w.name}</h3>
                <p className="hd-muted">{w.description}</p>
              </div>
              <span className="hd-badge">
                {w.id.startsWith("core.") ? t("catalogIncluded") : w.id.split(".")[0]}
              </span>
              <button
                type="button"
                className="hd-button hd-button-primary"
                aria-label={t("addNamed", { name: w.name })}
                onClick={() => onAdd(w.id)}
              >
                {t("add")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
