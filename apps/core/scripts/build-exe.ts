// SPDX-License-Identifier: AGPL-3.0-only
// Packages HypeDesk as a folder (#185): the compiled core (hypedesk-core, #246) plus the dashboard
// build next to it. The desktop app (HypeDesk.exe, apps/desktop) is built with Cargo and copied in
// by CI before the installer is made.
// The dashboard stays a folder, not embedded: the core serves it from disk with node:fs, and
// embedding would need Bun's embedded-file API in the core (AGENTS.md: core on node:* APIs).
// The keyring binding is native, so build on the target OS (CI uses windows-latest).
// Usage (apps/core): bun run build:exe [bun-windows-x64 | bun-darwin-arm64 | bun-linux-x64]
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { DASHBOARD_DIR } from "../src/api/dashboard.ts";
import { OFFICIAL_WIDGETS_DIR } from "../src/widgets/index.ts";

const target = process.argv[2] ?? "bun-windows-x64";
const core = fileURLToPath(new URL("..", import.meta.url));
const root = join(core, "..", "..");
const out = join(core, "dist", "hypedesk");
const exe = join(out, target.includes("windows") ? "hypedesk-core.exe" : "hypedesk-core");
const { version } = JSON.parse(readFileSync(join(core, "package.json"), "utf8")) as {
  version: string;
};
const run = (args: string[]) => execFileSync("bun", args, { cwd: root, stdio: "inherit" });

rmSync(out, { recursive: true, force: true });
run(["run", "--filter", "@hypedesk/dashboard", "build"]);
run([
  "build",
  "--compile",
  "--minify",
  `--target=${target}`,
  join(core, "src", "app.ts"),
  "--outfile",
  exe,
  // Bun applies the Windows PE options only when building on Windows (CI); the installer has its
  // own icon. No console window (#244): output goes to <dataDir>/logs instead. The version info
  // (#247) is what SignPath checks before signing: product name = project name, and the PE version
  // is numeric only, so a pre-release tag like 0.1.0-alpha.6 becomes 0.1.0.0. prerelease.yml
  // fails the build if any of these fields go missing.
  ...(target.includes("windows") && process.platform === "win32"
    ? [
        `--windows-icon=${join(core, "installer", "hypedesk.ico")}`,
        "--windows-hide-console",
        "--windows-title=HypeDesk",
        "--windows-publisher=HypeDesk",
        `--windows-version=${version.split("-")[0]}.0`,
        "--windows-description=HypeDesk",
        "--windows-copyright=Copyright (C) HypeDesk contributors. AGPL-3.0-only.",
      ]
    : []),
]);
cpSync(DASHBOARD_DIR, join(out, "dashboard"), { recursive: true });
cpSync(OFFICIAL_WIDGETS_DIR, join(out, "widgets"), { recursive: true });
for (const file of ["LICENSE", "THIRD_PARTY_NOTICES.md"])
  copyFileSync(join(root, file), join(out, file));
console.log(`Built ${exe}`);
