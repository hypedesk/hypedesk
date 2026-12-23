// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { widgetManifest } from "../src/index.ts";

const valid = {
  id: "alert-box",
  name: "Alert Box",
  author: "HypeDesk",
  version: "1.0.0",
  license: "MIT",
};

describe("widget.json", () => {
  it("accepts a minimal manifest and defaults the network permission to off", () => {
    expect(widgetManifest.parse(valid).permissions).toEqual({ network: false });
  });

  it.each([
    ["an id that could leave the widgets folder", { id: "../evil" }],
    ["a version that is not semver", { version: "1.0" }],
    ["a permission that does not exist", { permissions: { camera: true } }],
  ])("rejects %s", (_, patch) => {
    expect(widgetManifest.safeParse({ ...valid, ...patch }).success).toBe(false);
  });

  it("accepts the network permission", () => {
    expect(
      widgetManifest.parse({ ...valid, permissions: { network: true } }).permissions.network,
    ).toBe(true);
  });
});
