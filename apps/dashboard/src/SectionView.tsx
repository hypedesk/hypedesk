// SPDX-License-Identifier: AGPL-3.0-only
// A section other than Panel (BRIEF §6 v26, #438), laid out like Settings was (#343): a grouped
// menu with one entry per page, one page at a time. In the dock and on a phone the menu and the
// page take turns (drill-down, #350). The page is in the URL, so the menu entries are links.
import { type MouseEvent, type ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { hrefOf, type Route, type SectionId } from "./routes.ts";
import "./settings.css";

export interface SettingsPage {
  /** The page's URL segment: `/<section>/<id>`. */
  id: string;
  label: string;
  render: () => ReactNode;
}
export interface SettingsGroup {
  label: string;
  pages: SettingsPage[];
}

/** A plain left click on an in-app link navigates without a reload; others keep the browser's. */
export function onLinkClick(e: MouseEvent, go: () => void) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  go();
}

export function SectionView({
  section,
  label,
  groups,
  page,
  compact,
  onNavigate,
  onClose,
}: {
  section: SectionId;
  label: string;
  groups: SettingsGroup[];
  /** The page in the URL, already checked against `groups`; none opens the first (or the menu). */
  page?: string;
  /** Dock and phone: menu → page drill-down instead of side by side. */
  compact: boolean;
  onNavigate(route: Route): void;
  /** Dock and phone: back to Panel. */
  onClose(): void;
}) {
  const { t } = useTranslation();
  const pages = groups.flatMap((g) => g.pages);
  // A section with one page shows it without the menu.
  const single = pages.length === 1;
  const current = single ? pages[0] : pages.find((p) => p.id === page);
  const shown = current ?? (compact ? undefined : pages[0]);
  const menu = !single && (!compact || !shown);
  const heading = useRef<HTMLHeadingElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: every page change (and opening) moves focus to the page heading.
  useEffect(() => {
    heading.current?.focus();
  }, [shown?.id]);

  const pageRoute = (id?: string): Route => (id ? { section, page: id } : { section });
  const body = shown ? (
    <div className="hd-settings-body">{shown.render()}</div>
  ) : (
    // Until its pages move out of Settings (#440, #441).
    <div className="hd-settings-body">
      <p className="hd-muted">{t("sectionNav.empty")}</p>
      <a
        href={hrefOf({ section: "settings" }, location.search)}
        onClick={(e) => onLinkClick(e, () => onNavigate({ section: "settings" }))}
      >
        {t("sectionNav.openSettings")}
      </a>
    </div>
  );

  return (
    <section className="hd-settings" aria-label={label} data-compact={compact || undefined}>
      {/* Dock and phone (#350): a full-screen sheet, Close always on top. */}
      {compact && (
        <div className="hd-settings-sheet-bar">
          {shown && !single ? (
            <button
              type="button"
              className="hd-button hd-settings-back"
              onClick={() => onNavigate(pageRoute())}
            >
              <span aria-hidden="true">← </span>
              {t("sectionNav.backToMenu", { section: label })}
            </button>
          ) : (
            <span className="hd-settings-sheet-title">{label}</span>
          )}
          <button type="button" className="hd-button" onClick={onClose}>
            {t("close")}
          </button>
        </div>
      )}
      {menu && pages.length > 0 && (
        <nav className="hd-settings-nav" aria-label={label}>
          {groups.map((g, i) => (
            <div key={g.label} className="hd-settings-group">
              <p className="hd-settings-group-label" id={`hd-settings-group-${i}`}>
                {g.label}
              </p>
              <ul aria-labelledby={`hd-settings-group-${i}`}>
                {g.pages.map((p) => (
                  <li key={p.id}>
                    <a
                      className="hd-settings-item"
                      href={hrefOf(pageRoute(p.id), location.search)}
                      aria-current={p.id === shown?.id ? "page" : undefined}
                      onClick={(e) => onLinkClick(e, () => onNavigate(pageRoute(p.id)))}
                    >
                      {p.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      )}
      {(shown || pages.length === 0) && (
        <div className="hd-settings-page">
          <h1 ref={heading} tabIndex={-1}>
            {shown?.label ?? label}
          </h1>
          {body}
        </div>
      )}
    </section>
  );
}
