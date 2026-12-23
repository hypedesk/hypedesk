// SPDX-License-Identifier: AGPL-3.0-only
// The left navigation rail (BRIEF §6 v28, #539): the five sections as links, an icon with its short
// label below, Settings pinned at the bottom. Hover and focus show the full name, its status and the
// shortcut. One tab stop: the current item; Up/Down, Home and End move between items. In the dock and
// on a phone it is a bottom icon bar with the same items (#439), where Left/Right move. Panel carries
// the activity badge while another section shows; Stream a dot while live; Connections a "!" while a
// source is down; Settings a dot while an update waits, and then leads to the Updates page (#452).
import { StatusDot } from "@hypedesk/ui";
import { useSourceStatus, useViewerStats } from "@hypedesk/widget-sdk";
import type { ComponentProps, KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { hrefOf, type Route, type SectionId } from "../lib/routes.ts";
import { streamStart } from "../lib/viewer-metrics.ts";
import { badgeText } from "./activity-badge.ts";
import { onLinkClick } from "./SectionView.tsx";
import type { Section } from "./sections.tsx";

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

/** The rail with the stream's and the sources' live status, from the widget host. */
export function StatusRail(props: Omit<ComponentProps<typeof Rail>, "live" | "sourceDown">) {
  const live = streamStart(useViewerStats()) !== undefined;
  const sources = useSourceStatus();
  const down = (["error", "reconnecting"] as const).find((status) =>
    sources.some((s) => s.status === status),
  );
  return <Rail {...props} live={live} sourceDown={down} />;
}

export function Rail({
  sections,
  current,
  onNavigate,
  awayEvents = 0,
  bottom = false,
  updateAvailable = false,
  live = false,
  sourceDown,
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
  /** The stream is live: a dot on Stream. */
  live?: boolean;
  /** The worst status among the sources that are down: a "!" on Connections. */
  sourceDown?: "error" | "reconnecting";
}) {
  const { t } = useTranslation();
  const item = (s: Section) => {
    const count = s.id === "panel" && current !== "panel" ? awayEvents : 0;
    const update = s.id === "settings" && updateAvailable;
    const route: Route = update ? { section: s.id, page: "about" } : { section: s.id };
    const status = count
      ? t("rail.newEvents", { count })
      : update
        ? t("rail.updateAvailable")
        : s.id === "stream" && live
          ? t("rail.live")
          : s.id === "connections" && sourceDown
            ? t("rail.sourceDown")
            : undefined;
    // The status is part of the name, not announced live (BRIEF §6 v26). The label shown is the short
    // one; the name stays the full one (it contains the short one).
    const name = status ? `${s.label}, ${status}` : s.label;
    const key = sections.indexOf(s) + 1;
    return (
      <li key={s.id}>
        <a
          className="hd-rail-item"
          href={hrefOf(route, location.search)}
          aria-current={s.id === current ? "page" : undefined}
          aria-label={name}
          tabIndex={s.id === current ? 0 : -1}
          aria-keyshortcuts={`Control+${key}`}
          title={bottom ? name : undefined}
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
            {s.id === "stream" && live && <StatusDot live />}
            {s.id === "connections" && sourceDown && (
              <span className="hd-rail-badge" data-status={sourceDown} aria-hidden="true">
                !
              </span>
            )}
          </span>
          <span className="hd-rail-label">{t(`sections.short.${s.id}`)}</span>
        </a>
        {!bottom && (
          <span className="hd-rail-tip" aria-hidden="true">
            {name}
            <kbd>Ctrl+{key}</kbd>
          </span>
        )}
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
  return (
    <nav
      className="hd-rail"
      aria-label={t("rail.label")}
      data-coachmark="rail"
      onKeyDown={(e) => onNavKey(e, RAIL_MOVES)}
    >
      <ul className="hd-rail-list">{sections.filter((s) => s.id !== "settings").map(item)}</ul>
      <ul className="hd-rail-list hd-rail-bottom">
        {sections.filter((s) => s.id === "settings").map(item)}
      </ul>
    </nav>
  );
}
