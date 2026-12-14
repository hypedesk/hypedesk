// SPDX-License-Identifier: AGPL-3.0-only
// Section routes (BRIEF §6 v26, #438): every section and page has a URL, `/<section>/<page>`, on
// the History API with no router dependency, so deep links, reload, Back and Forward work.
import { createContext, useSyncExternalStore } from "react";

/** The sections, in rail order (Ctrl+1…5). A sixth section is a BRIEF change. */
export const SECTION_IDS = ["panel", "overlays", "stream", "connections", "settings"] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export interface Route {
  section: SectionId;
  /** A page of the section; none opens the section's first page (or its menu, in compact). */
  page?: string;
  /** The overlay instance whose editor is open (#440): only on `/overlays/widgets/<instance>`. */
  instance?: string;
}

/** Query parameters that survive navigation: the context and the widget page's language. */
const KEPT = ["view", "lang"];

/** The route a path names. Unknown paths open Panel; Panel has no pages. */
export function parsePath(pathname: string): Route {
  const [first = "", page, instance] = pathname.split("/").filter(Boolean);
  const section = SECTION_IDS.find((s) => s === first && s !== "panel");
  if (!section) return { section: "panel" };
  if (!page) return { section };
  if (section === "overlays" && page === "widgets" && instance) return { section, page, instance };
  return { section, page };
}

/** The URL of a route, keeping `?view=` and `?lang=` from `search`. */
export function hrefOf(route: Route, search: string): string {
  const path =
    route.section === "panel"
      ? "/"
      : `/${[route.section, route.page, route.page && route.instance]
          .filter(Boolean)
          .map((s) => encodeURIComponent(s as string))
          .join("/")}`;
  const query = new URLSearchParams(
    [...new URLSearchParams(search)].filter(([key]) => KEPT.includes(key)),
  ).toString();
  return query ? `${path}?${query}` : path;
}

/** Old Settings pages (page id) that moved to another section: their links redirect here. */
const MOVED: Readonly<Record<string, Route>> = {
  streamInfo: { section: "stream", page: "info" },
  sources: { section: "connections", page: "sources" },
  bridgePack: { section: "connections", page: "bridge-pack" },
  obs: { section: "connections", page: "obs" },
  browserSources: { section: "connections", page: "obs" },
  overlayWidgets: { section: "overlays", page: "widgets" },
  alerts: { section: "overlays", page: "alerts" },
};

/**
 * The route to show for a path, given each section's page ids: a page the section does not have is
 * dropped. The app replaces the URL when this differs from it (redirects go here too).
 */
export function resolveRoute(
  pathname: string,
  pages: Readonly<Record<SectionId, readonly string[]>>,
): Route {
  let route = parsePath(pathname);
  if (route.section === "settings" && route.page && Object.hasOwn(MOVED, route.page))
    route = MOVED[route.page] as Route;
  if (route.page && !pages[route.section].includes(route.page)) return { section: route.section };
  return route;
}

const NAVIGATE = "hypedesk:navigate";
const here = () => location.pathname + location.search;

/** The URL a leave guard keeps, and whether the user lets it go. */
let guard: { href: string; ask(): boolean } | undefined;

/**
 * While set, leaving the current URL asks `ask` first, by navigate() (the rail, the bottom bar,
 * Ctrl+1…5, any link) or by Back and Forward: the overlay editor's unsaved changes (#411, #440).
 * Returns the release.
 */
export function guardLeave(ask: () => boolean): () => void {
  const mine = { href: here(), ask };
  guard = mine;
  return () => {
    if (guard === mine) guard = undefined;
  };
}

/**
 * Goes to a route: pushes a history entry, or replaces the current one (redirects). False when a
 * leave guard kept the user where they are.
 */
export function navigate(route: Route, { replace = false } = {}): boolean {
  const href = hrefOf(route, location.search);
  if (href === here()) return true;
  if (guard && guard.href !== href && !guard.ask()) return false;
  history[replace ? "replaceState" : "pushState"](null, "", href);
  dispatchEvent(new Event(NAVIGATE));
  return true;
}

/** Back and Forward have already moved the URL: a guard that says no puts it back. */
function onPopState() {
  if (guard && guard.href !== here() && !guard.ask())
    return history.pushState(null, "", guard.href);
  dispatchEvent(new Event(NAVIGATE));
}
let popping = false;

const subscribe = (onChange: () => void) => {
  // One listener for the app, so a guard asks once however many components follow the URL.
  if (!popping) {
    popping = true;
    addEventListener("popstate", onPopState);
  }
  addEventListener(NAVIGATE, onChange);
  return () => removeEventListener(NAVIGATE, onChange);
};

/** The current path; re-renders on navigate(), Back and Forward. */
export const usePathname = () => useSyncExternalStore(subscribe, () => location.pathname);

/**
 * Opens a route from inside a widget, e.g. the alert queue's "Alert settings" link (#346). Absent
 * outside the app (a widget page in OBS has nowhere to go).
 */
export const NavigateContext = createContext<((route: Route) => void) | undefined>(undefined);
