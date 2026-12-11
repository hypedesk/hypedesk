// SPDX-License-Identifier: AGPL-3.0-only
// Settings (#343): a full section over the dashboard, like a desktop app's settings screen. A
// grouped menu with one entry per option; one page at a time, remembered. In the dock and on a
// phone the menu and the page take turns (drill-down).
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import "./settings.css";

export interface SettingsPage {
  id: string;
  label: string;
  render: () => ReactNode;
}
export interface SettingsGroup {
  label: string;
  pages: SettingsPage[];
}

const PAGE_KEY = "hypedesk.settingsPage";

// ponytail: localStorage like the language and viewer mode, until settings persistence lands (#24).
function readPage(): string | null {
  try {
    return localStorage.getItem(PAGE_KEY);
  } catch {
    return null;
  }
}
function savePage(id: string) {
  try {
    localStorage.setItem(PAGE_KEY, id);
  } catch {
    // Storage blocked: the page just isn't remembered.
  }
}

export function SettingsView({
  groups,
  compact,
  onClose,
}: {
  groups: SettingsGroup[];
  /** Dock and phone: menu → page drill-down instead of side by side. */
  compact: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const pages = groups.flatMap((g) => g.pages);
  const [current, setCurrent] = useState(() => {
    const saved = readPage();
    return pages.some((p) => p.id === saved) ? (saved as string) : (pages[0]?.id ?? "");
  });
  const [showPage, setShowPage] = useState(!compact);
  const page = pages.find((p) => p.id === current);
  const heading = useRef<HTMLHeadingElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: every page change (and opening) moves focus to the page heading.
  useEffect(() => {
    if (showPage) heading.current?.focus();
  }, [current, showPage]);

  const choose = (id: string) => {
    setCurrent(id);
    savePage(id);
    setShowPage(true);
  };

  return (
    <section className="hd-settings" aria-label={t("settings")} data-compact={compact || undefined}>
      {(!compact || !showPage) && (
        <nav className="hd-settings-nav" aria-label={t("settings")}>
          <button type="button" className="hd-button hd-settings-back" onClick={onClose}>
            <span aria-hidden="true">← </span>
            {t("settingsNav.back")}
          </button>
          {groups.map((g, i) => (
            <div key={g.label} className="hd-settings-group">
              <p className="hd-settings-group-label" id={`hd-settings-group-${i}`}>
                {g.label}
              </p>
              <ul aria-labelledby={`hd-settings-group-${i}`}>
                {g.pages.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className="hd-settings-item"
                      aria-current={p.id === current ? "page" : undefined}
                      onClick={() => choose(p.id)}
                    >
                      {p.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      )}
      {showPage && page && (
        <div className="hd-settings-page">
          {compact && (
            <button
              type="button"
              className="hd-button hd-settings-back"
              onClick={() => setShowPage(false)}
            >
              <span aria-hidden="true">← </span>
              {t("settingsNav.allSettings")}
            </button>
          )}
          <h1 ref={heading} tabIndex={-1}>
            {page.label}
          </h1>
          <div className="hd-settings-body">{page.render()}</div>
        </div>
      )}
    </section>
  );
}
