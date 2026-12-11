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

  it("accepts the network permission and a $schema link", () => {
    const m = widgetManifest.parse({
      ...valid,
      $schema: "../../schemas/widget.schema.json",
      permissions: { network: true },
    });
    expect(m.permissions.network).toBe(true);
  });

  it.each([
    ["an id that is not a folder-safe slug", { id: "../evil" }],
    ["an uppercase id", { id: "Alert" }],
    ["a missing name", { name: "" }],
    ["a version that is not semver", { version: "1.0" }],
    ["an unknown key", { canvases: {} }],
    ["an unknown permission", { permissions: { camera: true } }],
  ])("rejects %s", (_, patch) => {
    expect(widgetManifest.safeParse({ ...valid, ...patch }).success).toBe(false);
  });
});
