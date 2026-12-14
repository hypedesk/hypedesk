// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

// Compiling a binary is slow, so this runs in CI only (all three runners). The binary lives
// outside the repo, so the native binding must come from the executable itself, not node_modules.
test.runIf(process.env.CI)(
  "the keyring binding works under bun build --compile",
  () => {
    const dir = mkdtempSync(join(tmpdir(), "hypedesk-keychain-"));
    try {
      const exe = join(dir, process.platform === "win32" ? "probe.exe" : "probe");
      const entry = join(import.meta.dirname, "..", "fixtures", "keychain-probe.ts");
      execFileSync("bun", ["build", "--compile", entry, "--outfile", exe], { stdio: "pipe" });
      const out = execFileSync(exe, { cwd: dir, encoding: "utf8", timeout: 30_000 });
      const result = JSON.parse(out.trim().split("\n").at(-1) ?? "{}");
      expect(result.loaded).toBe(true);
      if (result.available) expect(result.found).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  120_000,
);
