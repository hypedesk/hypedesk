// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { checkFiles, expectedLicense } from "../check-spdx.ts";

describe("expectedLicense", () => {
  it.each([
    ["packages/widget-sdk/src/index.ts", "MIT"],
    ["apps/core/src/index.ts", "AGPL-3.0-only"],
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
});
