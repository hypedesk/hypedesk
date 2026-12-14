// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Section routes (BRIEF §6 v26, #438): `/<section>/<page>` on the History API, no router.
import { act, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import {
  guardLeave,
  hrefOf,
  navigate,
  parsePath,
  resolveRoute,
  usePathname,
} from "../../src/lib/routes.ts";

test.each([
  ["/", { section: "panel" }],
  ["", { section: "panel" }],
  ["/overlays", { section: "overlays" }],
  ["/stream", { section: "stream" }],
  ["/connections/", { section: "connections" }],
  ["/settings", { section: "settings" }],
  ["/settings/theme", { section: "settings", page: "theme" }],
  ["/settings/theme/", { section: "settings", page: "theme" }],
  // The overlay editor of one instance (#440); a third segment means nothing anywhere else.
  ["/overlays/widgets/i1", { section: "overlays", page: "widgets", instance: "i1" }],
  ["/overlays/alerts/i1", { section: "overlays", page: "alerts" }],
  ["/settings/theme/x", { section: "settings", page: "theme" }],
])("parses %s", (path, route) => {
  expect(parsePath(path)).toEqual(route);
});

test.each(["/nope", "/panel", "/overlay", "/settingsx/theme", "/api"])(
  "an unknown path %s opens Panel",
  (path) => {
    expect(parsePath(path)).toEqual({ section: "panel" });
  },
);

test.each([
  [{ section: "panel" }, "", "/"],
  [{ section: "overlays" }, "", "/overlays"],
  [{ section: "settings", page: "theme" }, "", "/settings/theme"],
  // The page of Panel means nothing: it has no pages.
  [{ section: "panel", page: "x" }, "", "/"],
  [{ section: "overlays", page: "widgets", instance: "i1" }, "", "/overlays/widgets/i1"],
])("builds %o", (route, search, href) => {
  expect(hrefOf(route as never, search)).toBe(href);
});

test("keeps ?view= and ?lang= across navigation, and nothing else", () => {
  expect(hrefOf({ section: "stream" }, "?view=dock&lang=es&widget=w1")).toBe(
    "/stream?view=dock&lang=es",
  );
  expect(hrefOf({ section: "panel" }, "?view=mobile")).toBe("/?view=mobile");
  expect(hrefOf({ section: "settings" }, "?foo=1")).toBe("/settings");
});

const pages = {
  panel: [],
  overlays: ["widgets", "alerts"],
  stream: [],
  connections: [],
  settings: ["language", "theme"],
};

test("resolveRoute drops a page its section does not have", () => {
  expect(resolveRoute("/settings/theme", pages)).toEqual({ section: "settings", page: "theme" });
  expect(resolveRoute("/settings/nope", pages)).toEqual({ section: "settings" });
  expect(resolveRoute("/stream/info", pages)).toEqual({ section: "stream" });
  expect(resolveRoute("/whatever", pages)).toEqual({ section: "panel" });
});

test("resolveRoute keeps the editor's instance only on a page that exists", () => {
  expect(resolveRoute("/overlays/widgets/i1", pages)).toEqual({
    section: "overlays",
    page: "widgets",
    instance: "i1",
  });
});

test.each([
  ["/settings/overlayWidgets", { section: "overlays", page: "widgets" }],
  ["/settings/alerts", { section: "overlays", page: "alerts" }],
  // Not a moved page: inherited object keys are no redirect.
  ["/settings/constructor", { section: "settings" }],
])("the old Settings page %s redirects to its new place", (path, route) => {
  expect(resolveRoute(path, pages)).toEqual(route);
});

test.each([
  ["/settings/streamInfo", { section: "stream", page: "info" }],
  ["/settings/sources", { section: "connections", page: "sources" }],
  ["/settings/bridgePack", { section: "connections", page: "bridge-pack" }],
  ["/settings/obs", { section: "connections", page: "obs" }],
  ["/settings/browserSources", { section: "connections", page: "obs" }],
])("an old Settings page %s redirects to its new place (#441)", (path, route) => {
  expect(
    resolveRoute(path, {
      ...pages,
      stream: ["info"],
      connections: ["sources", "bridge-pack", "obs"],
    }),
  ).toEqual(route);
});

afterEach(() => vi.unstubAllGlobals());

/** Every path the app rendered. */
const seen: string[] = [];
function Probe() {
  seen.push(usePathname());
  return null;
}

test("a leave guard asks before navigate() and Back leave its URL", () => {
  navigate({ section: "overlays", page: "widgets" });
  navigate({ section: "overlays", page: "widgets", instance: "i1" });
  let answer = false;
  const ask = vi.fn(() => answer);
  const release = guardLeave(ask);
  // navigate() to the same URL asks nothing; elsewhere, "Cancel" stays.
  expect(navigate({ section: "overlays", page: "widgets", instance: "i1" })).toBe(true);
  expect(ask).not.toHaveBeenCalled();
  expect(navigate({ section: "panel" })).toBe(false);
  expect(location.pathname).toBe("/overlays/widgets/i1");
  // Back: the URL already changed, so a "Cancel" puts it back, and nothing re-renders.
  seen.length = 0;
  render(<Probe />);
  history.replaceState(null, "", "/overlays/widgets");
  act(() => {
    dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(ask).toHaveBeenCalledTimes(2);
  expect(location.pathname).toBe("/overlays/widgets/i1");
  expect(seen.at(-1)).toBe("/overlays/widgets/i1");
  // "OK" leaves.
  answer = true;
  act(() => {
    expect(navigate({ section: "stream" })).toBe(true);
  });
  expect(location.pathname).toBe("/stream");
  expect(seen.at(-1)).toBe("/stream");
  // Released: nothing asks.
  release();
  navigate({ section: "panel" });
  expect(ask).toHaveBeenCalledTimes(3);
});
