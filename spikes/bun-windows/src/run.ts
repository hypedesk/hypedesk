// SPDX-License-Identifier: AGPL-3.0-only
// Spike #7 — runs every check and prints a result table. Works under `bun`, `node` (if installed) and as a compiled .exe.
import { checks } from "./checks";

const runtime = typeof Bun !== "undefined" ? `bun ${Bun.version}` : `node ${process.version}`;
const compiled = process.execPath.toLowerCase().endsWith(".exe") && !/[\\/](bun|node)\.exe$/i.test(process.execPath);
console.log(`runtime: ${runtime}${compiled ? " (compiled binary)" : ""} · ${process.platform}-${process.arch}\n`);

let failed = 0;
for (const c of checks) {
  const t0 = performance.now();
  try {
    const detail = await c.run();
    const skip = detail.startsWith("SKIP:");
    console.log(`${skip ? "SKIP" : "OK  "}  ${c.name}  (${Math.round(performance.now() - t0)} ms)\n      ${skip ? detail.slice(5) : detail}`);
  } catch (e) {
    failed++;
    const err = e as Error;
    console.log(`FAIL  ${c.name}  (${Math.round(performance.now() - t0)} ms)\n      ${err.name}: ${err.message}\n      ${(err.stack ?? "").split("\n").slice(1, 3).join("\n      ")}`);
  }
}
console.log(`\n${checks.length - failed}/${checks.length} without failures`);
process.exit(failed ? 1 : 0);
