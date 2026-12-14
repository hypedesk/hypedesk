// SPDX-License-Identifier: AGPL-3.0-only
// The left navigation rail (BRIEF §6 v26, #438): the five sections as links, Settings pinned at the
// bottom. Expanded (icon + label) or collapsed to icons, remembered per device. One tab stop: the
// current item; Up/Down, Home and End move between items.
import { type KeyboardEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { hrefOf, type SectionId } from "./routes.ts";
import { onLinkClick } from "./SectionView.tsx";
import { Icon } from "./Shell.tsx";
import type { Section } from "./sections.tsx";

const COLLAPSED_KEY = "hypedesk.railCollapsed";

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}
function saveCollapsed(collapsed: boolean) {
  try {
    localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
  } catch {
    // Storage blocked: the choice lasts until reload.
  }
}

const MOVES: Record<string, (i: number, n: number) => number> = {
  ArrowDown: (i, n) => (i + 1) % n,
  ArrowUp: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

/** Arrow keys, Home and End move focus between the rail's items (roving focus). */
function onRailKey(e: KeyboardEvent<HTMLElement>) {
  const move = MOVES[e.key];
  if (!move || e.altKey || e.ctrlKey || e.metaKey) return;
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>(".hd-rail-item")];
  const i = items.indexOf(e.target as HTMLElement);
  if (i < 0) return;
  e.preventDefault();
  items[move(i, items.length)]?.focus();
}

export function Rail({
  sections,
  current,
  onNavigate,
}: {
  sections: Section[];
  current: SectionId;
  onNavigate(section: SectionId): void;
}) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const item = (s: Section) => (
    <li key={s.id}>
      <a
        className="hd-rail-item"
        href={hrefOf({ section: s.id }, location.search)}
        aria-current={s.id === current ? "page" : undefined}
        tabIndex={s.id === current ? 0 : -1}
        title={collapsed ? s.label : undefined}
        onClick={(e) => onLinkClick(e, () => onNavigate(s.id))}
      >
        {s.icon}
        <span className="hd-rail-label">{s.label}</span>
      </a>
    </li>
  );
  const toggle = collapsed ? t("rail.expand") : t("rail.collapse");
  return (
    <nav
      className="hd-rail"
      aria-label={t("rail.label")}
      data-collapsed={collapsed || undefined}
      onKeyDown={onRailKey}
    >
      <ul className="hd-rail-list">{sections.filter((s) => s.id !== "settings").map(item)}</ul>
      <ul className="hd-rail-list hd-rail-bottom">
        {sections.filter((s) => s.id === "settings").map(item)}
      </ul>
      <button
        type="button"
        className="hd-icon-button hd-rail-toggle"
        aria-expanded={!collapsed}
        aria-label={toggle}
        title={toggle}
        onClick={() => {
          setCollapsed(!collapsed);
          saveCollapsed(!collapsed);
        }}
      >
        <Icon>
          <path d={collapsed ? "M9 6l6 6-6 6" : "M15 6l-6 6 6 6"} />
        </Icon>
      </button>
    </nav>
  );
}
