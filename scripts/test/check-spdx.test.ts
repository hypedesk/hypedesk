// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { checkFiles, expectedLicense, isSourceFile } from "../check-spdx.ts";

describe("isSourceFile", () => {
  it.each([
    "apps/core/src/index.ts",
    "packages/ui/src/Button.tsx",
    "scripts/x.js",
    "vite.config.mjs",
    "apps/overlays/src/a.css",
    ".github/workflows/ci.yml",
    "x.yaml",
    "apps/desktop/src/main.rs",
  ])("checks %s", (path) => {
    expect(isSourceFile(path)).toBe(true);
  });

  it.each([
    "package.json",
    "bun.lock",
    "README.md",
    "packages/ui/dist/index.js",
    "apps/core/src/generated/events.ts",
    "packages/ui/src/types.d.ts",
    "docs/mockups/app.js",
  ])("skips %s", (path) => {
    expect(isSourceFile(path)).toBe(false);
  });
});

describe("expectedLicense", () => {
  it.each([
    ["packages/widget-sdk/src/index.ts", "MIT"],
    ["packages/theme-kit/src/index.ts", "MIT"],
    ["schemas/src/event.ts", "MIT"],
    ["themes/neon/theme.css", "MIT"],
    ["packs/example/generate.ts", "MIT"],
    ["apps/core/src/index.ts", "AGPL-3.0-only"],
    ["packages/shared/src/index.ts", "AGPL-3.0-only"],
    ["packages/ui/src/index.ts", "AGPL-3.0-only"],
    ["scripts/check-spdx.ts", "AGPL-3.0-only"],
    [".github/workflows/ci.yml", "AGPL-3.0-only"],
  ])("%s → %s", (path, license) => {
    expect(expectedLicense(path)).toBe(license);
  });
});

describe("checkFiles", () => {
  const read = (files: Record<string, string>) => (path: string) => files[path] ?? "";

  it("accepts correct headers in every comment style, after a shebang", () => {
    const files = {
      "apps/core/src/a.ts": "// SPDX-License-Identifier: AGPL-3.0-only\nexport {};\n",
      "apps/core/src/b.css": "/* SPDX-License-Identifier: AGPL-3.0-only */\n",
      "ci.yml": "# SPDX-License-Identifier: AGPL-3.0-only\nname: CI\n",
      "scripts/c.ts": "#!/usr/bin/env bun\n// SPDX-License-Identifier: AGPL-3.0-only\n",
      "packages/widget-sdk/src/d.ts": "// SPDX-License-Identifier: MIT\n",
    };
    expect(checkFiles(Object.keys(files), read(files))).toEqual([]);
  });

  it("reports a missing header", () => {
    const files = { "apps/core/src/a.ts": "export {};\n" };
    expect(checkFiles(Object.keys(files), read(files))).toEqual([
      "apps/core/src/a.ts: missing SPDX-License-Identifier: AGPL-3.0-only",
    ]);
  });

  it("reports the wrong license for the package", () => {
    const files = { "packages/widget-sdk/src/a.ts": "// SPDX-License-Identifier: AGPL-3.0-only\n" };
    expect(checkFiles(Object.keys(files), read(files))).toEqual([
      "packages/widget-sdk/src/a.ts: expected SPDX-License-Identifier: MIT, found AGPL-3.0-only",
    ]);
  });

  it("ignores a header buried below the top of the file", () => {
    const files = { "apps/core/src/a.ts": "a\nb\nc\n// SPDX-License-Identifier: AGPL-3.0-only\n" };
    expect(checkFiles(Object.keys(files), read(files))).toHaveLength(1);
  });

  it("ignores non-source files", () => {
    expect(checkFiles(["package.json", "README.md"], () => "")).toEqual([]);
  });
});
