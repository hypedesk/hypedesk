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
}

/** Query parameters that survive navigation: the context and the widget page's language. */
const KEPT = ["view", "lang"];

/** The route a path names. Unknown paths open Panel; Panel has no pages. */
export function parsePath(pathname: string): Route {
  const [first = "", page] = pathname.split("/").filter(Boolean);
  const section = SECTION_IDS.find((s) => s === first && s !== "panel");
  if (!section) return { section: "panel" };
  return page ? { section, page } : { section };
}

/** The URL of a route, keeping `?view=` and `?lang=` from `search`. */
export function hrefOf(route: Route, search: string): string {
  const path =
    route.section === "panel"
      ? "/"
      : `/${route.section}${route.page ? `/${encodeURIComponent(route.page)}` : ""}`;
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

/** Goes to a route: pushes a history entry, or replaces the current one (redirects). */
export function navigate(route: Route, { replace = false } = {}) {
  const href = hrefOf(route, location.search);
  if (href === location.pathname + location.search) return;
  history[replace ? "replaceState" : "pushState"](null, "", href);
  dispatchEvent(new Event(NAVIGATE));
}

const subscribe = (onChange: () => void) => {
  addEventListener("popstate", onChange);
  addEventListener(NAVIGATE, onChange);
  return () => {
    removeEventListener("popstate", onChange);
    removeEventListener(NAVIGATE, onChange);
  };
};

/** The current path; re-renders on navigate(), Back and Forward. */
export const usePathname = () => useSyncExternalStore(subscribe, () => location.pathname);

/**
 * Opens a route from inside a widget, e.g. the alert queue's "Alert settings" link (#346). Absent
 * outside the app (a widget page in OBS has nowhere to go).
 */
export const NavigateContext = createContext<((route: Route) => void) | undefined>(undefined);
