// SPDX-License-Identifier: AGPL-3.0-only
// The left navigation rail (BRIEF §6 v26, #438): the five sections as links, Settings pinned at the
// bottom. Expanded (icon + label) or collapsed to icons, remembered per device. One tab stop: the
// current item; Up/Down, Home and End move between items. In the dock and on a phone it is a bottom
// icon bar with the same items (#439), where Left/Right move. The Panel item carries the activity
// badge while another section shows; Settings a dot while an update waits, and then leads to the
// Updates page (#452).
import { type KeyboardEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "../components/icons.tsx";
import { hrefOf, type Route, type SectionId } from "../lib/routes.ts";
import { badgeText } from "./activity-badge.ts";
import { onLinkClick } from "./SectionView.tsx";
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

type Move = (i: number, n: number) => number;
const next: Move = (i, n) => (i + 1) % n;
const previous: Move = (i, n) => (i - 1 + n) % n;
const ENDS: Record<string, Move> = { Home: () => 0, End: (_, n) => n - 1 };
const RAIL_MOVES = { ...ENDS, ArrowDown: next, ArrowUp: previous };
const BAR_MOVES = { ...ENDS, ArrowRight: next, ArrowLeft: previous };

/** Arrow keys, Home and End move focus between the items (roving focus). */
function onNavKey(e: KeyboardEvent<HTMLElement>, moves: Record<string, Move>) {
  const move = moves[e.key];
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
  awayEvents = 0,
  bottom = false,
  updateAvailable = false,
}: {
  sections: Section[];
  current: SectionId;
  onNavigate(route: Route): void;
  /** Events since the user left Panel, for its badge; shown only while away. */
  awayEvents?: number;
  /** Dock and phone: a bottom icon bar instead of the left rail. */
  bottom?: boolean;
  /** The core offers an update (#452): a dot on Settings, which then opens the Updates page. */
  updateAvailable?: boolean;
}) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const item = (s: Section) => {
    const count = s.id === "panel" && current !== "panel" ? awayEvents : 0;
    const update = s.id === "settings" && updateAvailable;
    const route: Route = update ? { section: s.id, page: "about" } : { section: s.id };
    // The count is part of the name, not announced live (BRIEF §6 v26).
    // The bottom bar shows a short label; the name stays the full one (it contains the short one).
    const name = count
      ? `${s.label}, ${t("rail.newEvents", { count })}`
      : update
        ? `${s.label}, ${t("rail.updateAvailable")}`
        : bottom
          ? s.label
          : undefined;
    return (
      <li key={s.id}>
        <a
          className="hd-rail-item"
          href={hrefOf(route, location.search)}
          aria-current={s.id === current ? "page" : undefined}
          aria-label={name}
          tabIndex={s.id === current ? 0 : -1}
          title={collapsed || bottom ? (name ?? s.label) : undefined}
          onClick={(e) => onLinkClick(e, () => onNavigate(route))}
        >
          <span className="hd-rail-icon">
            {s.icon}
            {count > 0 && (
              <span className="hd-rail-badge" aria-hidden="true">
                {badgeText(count)}
              </span>
            )}
            {update && <span className="hd-rail-dot" aria-hidden="true" />}
          </span>
          <span className="hd-rail-label">{bottom ? t(`sections.short.${s.id}`) : s.label}</span>
        </a>
      </li>
    );
  };
  if (bottom)
    return (
      <nav
        className="hd-bottombar"
        aria-label={t("rail.label")}
        onKeyDown={(e) => onNavKey(e, BAR_MOVES)}
      >
        <ul className="hd-bottombar-list">{sections.map(item)}</ul>
      </nav>
    );
  const toggle = collapsed ? t("rail.expand") : t("rail.collapse");
  return (
    <nav
      className="hd-rail"
      aria-label={t("rail.label")}
      data-coachmark="rail"
      data-collapsed={collapsed || undefined}
      onKeyDown={(e) => onNavKey(e, RAIL_MOVES)}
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
