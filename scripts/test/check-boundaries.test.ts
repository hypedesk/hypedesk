// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { checkBoundaries, type Pkg } from "../check-boundaries.ts";

const PKGS: Pkg[] = [
  {
    dir: "apps/core",
    name: "@hypedesk/core",
    license: "AGPL-3.0-only",
    deps: ["@hypedesk/shared"],
  },
  { dir: "apps/dashboard", name: "@hypedesk/dashboard", license: "AGPL-3.0-only", deps: [] },
  { dir: "apps/desktop", name: "@hypedesk/desktop", license: "AGPL-3.0-only", deps: [] },
  { dir: "packages/shared", name: "@hypedesk/shared", license: "AGPL-3.0-only", deps: [] },
  { dir: "packages/theme-kit", name: "@hypedesk/theme-kit", license: "MIT", deps: [] },
  {
    dir: "packages/widget-sdk",
    name: "@hypedesk/widget-sdk",
    license: "MIT",
    deps: ["@hypedesk/theme-kit", "zod"],
  },
];

const check = (files: Record<string, string>, pkgs = PKGS) =>
  checkBoundaries(pkgs, Object.keys(files), (path) => files[path] ?? "");

describe("checkBoundaries", () => {
  it("passes relative imports inside a package and public cross-package imports", () => {
    expect(
      check({
        "apps/core/test/api/api.test.ts": `import { startApi } from "../../src/api/index.ts";`,
        "apps/dashboard/test/x.test.tsx": `import { createFakeHost } from "@hypedesk/widget-sdk/testing";\nimport "@hypedesk/shared";`,
        "packages/widget-sdk/src/index.ts": `export * from "@hypedesk/theme-kit";\nimport { z } from "zod";`,
        "apps/desktop/src/main.ts": `import type { Event } from "@hypedesk/shared";`,
      }),
    ).toEqual([]);
  });

  it("fails on a relative import leaving the package root", () => {
    expect(
      check({ "apps/core/test/e2e/smoke.spec.ts": `import "../../../dashboard/src/presets.ts";` }),
    ).toEqual([
      'apps/core/test/e2e/smoke.spec.ts:1: "../../../dashboard/src/presets.ts" leaves apps/core; import it through its package name',
    ]);
  });

  it("fails when an MIT package imports AGPL code", () => {
    expect(
      check({ "packages/widget-sdk/src/x.ts": `\nimport { z } from "@hypedesk/shared/testing";` }),
    ).toEqual([
      'packages/widget-sdk/src/x.ts:2: MIT package @hypedesk/widget-sdk imports AGPL "@hypedesk/shared/testing"',
    ]);
  });

  it("fails when an MIT package depends on AGPL code in package.json", () => {
    const pkgs = PKGS.map((p) =>
      p.name === "@hypedesk/theme-kit" ? { ...p, deps: ["@hypedesk/ui", "@hypedesk/core"] } : p,
    );
    expect(check({}, pkgs)).toEqual([
      "packages/theme-kit/package.json: MIT package @hypedesk/theme-kit depends on AGPL @hypedesk/ui",
      "packages/theme-kit/package.json: MIT package @hypedesk/theme-kit depends on AGPL @hypedesk/core",
    ]);
  });

  it("fails when apps/desktop imports apps/core", () => {
    expect(check({ "apps/desktop/src/main.ts": `import { main } from "@hypedesk/core";` })).toEqual(
      [
        'apps/desktop/src/main.ts:1: apps/desktop imports "@hypedesk/core"; talk to the core over HTTP',
      ],
    );
    const pkgs = PKGS.map((p) =>
      p.name === "@hypedesk/desktop" ? { ...p, deps: ["@hypedesk/core"] } : p,
    );
    expect(check({}, pkgs)).toEqual([
      "apps/desktop/package.json: apps/desktop depends on @hypedesk/core; talk to the core over HTTP",
    ]);
  });

  const D = "apps/dashboard/src";
  it("passes imports that follow the dashboard layers", () => {
    expect(
      check({
        [`${D}/main.tsx`]: `import { App } from "./app/App.tsx";`,
        [`${D}/app/App.tsx`]: `import "../features/panel/Panel.tsx";\nimport "../components/icons.tsx";\nimport "../lib/i18n.ts";`,
        [`${D}/features/panel/Panel.tsx`]: `import "./grid.ts";\nimport "../../components/action.tsx";\nimport "../../lib/routes.ts";`,
        [`${D}/components/action.tsx`]: `import "../lib/i18n.ts";\nimport "./icons.tsx";`,
        [`${D}/lib/i18n.ts`]: `import "./locales/en.json";`,
      }),
    ).toEqual([]);
  });

  it("fails when a dashboard layer imports a forbidden layer", () => {
    const path = `${D}/lib/x.ts`;
    expect(check({ [path]: `import "../app/App.tsx";` })).toEqual([
      `${path}:1: "../app/App.tsx": dashboard layer lib must not import app`,
    ]);
  });
});
