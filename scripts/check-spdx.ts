// SPDX-License-Identifier: AGPL-3.0-only
// Checks that every source file starts with the SPDX header for its license (BRIEF §8).
// Usage: bun scripts/check-spdx.ts
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const SOURCE = /\.(ts|tsx|js|mjs|css|ya?ml|rs)$/;
// Generated output and the visual-only mockups are not ours to header.
const SKIP = /(^|\/)(dist|generated|node_modules)\/|\.d\.ts$|^docs\//;
const MIT = /^(packages\/(widget-sdk|theme-kit|overlay-runtime)|schemas|themes|packs|widgets)\//;
const HEADER = /SPDX-License-Identifier:\s*([\w.+-]+)/;
const HEADER_LINES = 2; // a shebang may come first

export const isSourceFile = (path: string): boolean => SOURCE.test(path) && !SKIP.test(path);

export const expectedLicense = (path: string): string => (MIT.test(path) ? "MIT" : "AGPL-3.0-only");

export function checkFiles(paths: string[], read: (path: string) => string): string[] {
  const errors: string[] = [];
  for (const path of paths.filter(isSourceFile)) {
    const expected = expectedLicense(path);
    const head = read(path).split("\n", HEADER_LINES).join("\n");
    const found = HEADER.exec(head)?.[1];
    if (!found) errors.push(`${path}: missing SPDX-License-Identifier: ${expected}`);
    else if (found !== expected) {
      errors.push(`${path}: expected SPDX-License-Identifier: ${expected}, found ${found}`);
    }
  }
  return errors;
}

if (import.meta.main) {
  // Tracked plus new untracked files, honouring .gitignore.
  const paths = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter((path) => path && existsSync(path)); // skip deleted-but-staged files
  const errors = checkFiles(paths, (path) => readFileSync(path, "utf8"));
  for (const error of errors) console.error(error);
  if (errors.length > 0) process.exit(1);
  console.log("SPDX headers OK");
}
