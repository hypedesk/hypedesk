// SPDX-License-Identifier: AGPL-3.0-only
// The desktop app offers to restart a core whose version differs from its own (#245), so both
// must be released with the same version.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("the desktop app has the core's version", () => {
  const cargo = readFileSync("apps/desktop/Cargo.toml", "utf8");
  const core = JSON.parse(readFileSync("apps/core/package.json", "utf8")) as { version: string };
  expect(/^version = "(.+)"$/m.exec(cargo)?.[1]).toBe(core.version);
});
