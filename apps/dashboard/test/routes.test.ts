// SPDX-License-Identifier: AGPL-3.0-only
// Section routes (BRIEF §6 v26, #438): `/<section>/<page>` on the History API, no router.
import { expect, test } from "vitest";
import { hrefOf, parsePath, resolveRoute } from "../src/routes.ts";

test.each([
  ["/", { section: "panel" }],
  ["", { section: "panel" }],
  ["/overlays", { section: "overlays" }],
  ["/stream", { section: "stream" }],
  ["/connections/", { section: "connections" }],
  ["/settings", { section: "settings" }],
  ["/settings/theme", { section: "settings", page: "theme" }],
  ["/settings/theme/", { section: "settings", page: "theme" }],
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
  overlays: [],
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
