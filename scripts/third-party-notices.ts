// SPDX-License-Identifier: AGPL-3.0-only
// Generates the dependency tables in THIRD_PARTY_NOTICES.md from the installed runtime
// dependencies of every workspace (transitively) and checks their licenses (BRIEF §8).
// Usage: bun scripts/third-party-notices.ts          check (fails if out of date or a license is not allowed)
//        bun scripts/third-party-notices.ts --write  regenerate the file
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { expectedLicense } from "./check-spdx.ts";

type Repository = string | { url?: string };
type Deps = Record<string, string>;
export interface Pkg {
  name: string;
  version: string;
  license?: string | { type?: string };
  licenses?: { type?: string }[];
  repository?: Repository;
  homepage?: string;
  os?: string[];
  cpu?: string[];
  dependencies?: Deps;
  optionalDependencies?: Deps;
  peerDependencies?: Deps;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  devDependencies?: Deps;
}
export interface Dep {
  name: string;
  version: string;
  license: string;
  url: string;
}

// SPDX ids we accept in anything HypeDesk distributes. Add one only after checking it is
// compatible with both the AGPL-3.0 core and the MIT packages.
const ALLOWED = new Set([
  "MIT",
  "ISC",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "Apache-2.0",
  "OFL-1.1",
  "0BSD",
]);
const FILE = "THIRD_PARTY_NOTICES.md";

const alternatives = (expr: string) =>
  expr
    .replace(/[()]/g, "")
    .split(/\s+OR\s+/)
    .map((alt) => alt.split(/\s+AND\s+/).map((id) => id.trim()));

/** True when at least one OR-alternative is made only of allowed licenses. */
export const isAllowed = (expr: string): boolean =>
  alternatives(expr).some((ids) => ids.every((id) => ALLOWED.has(id)));

/** True when every OR-alternative includes GPL or AGPL code (LGPL is not flagged). */
export const isCopyleft = (expr: string): boolean =>
  alternatives(expr).every((ids) => ids.some((id) => /^A?GPL-/.test(id)));

export function sourceUrl(pkg: Pkg): string {
  const repo = typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url;
  if (repo) {
    const url = repo
      .replace(/^git\+/, "")
      .replace(/^git:\/\//, "https://")
      .replace(/^ssh:\/\/git@/, "https://")
      .replace(/^git@([^:]+):/, "https://$1/")
      .replace(/^github:/, "https://github.com/")
      .replace(/\.git$/, "");
    if (/^https?:\/\//.test(url)) return url;
    if (/^[\w.-]+\/[\w.-]+$/.test(url)) return `https://github.com/${url}`;
  }
  return pkg.homepage ?? `https://www.npmjs.com/package/${pkg.name}`;
}

const licenseOf = (pkg: Pkg): string =>
  (typeof pkg.license === "string" ? pkg.license : pkg.license?.type) ??
  pkg.licenses?.map((l) => l.type).join(" OR ") ??
  "UNKNOWN";

const byName = (a: Dep, b: Dep) =>
  a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en");

/**
 * Runtime dependencies reachable from `roots`: dependencies, optional dependencies and
 * required peers, transitively. Workspace packages are walked but not listed. Platform
 * builds (packages with `os`/`cpu`) differ per machine, so they are left out of the list
 * unless `includePlatform` is set (the license check still sees them).
 */
export function collect(
  roots: string[],
  read: (dir: string) => Pkg,
  resolve: (from: string, name: string) => string | undefined,
  isWorkspace: (dir: string) => boolean,
  includePlatform = false,
): Dep[] {
  const seen = new Set<string>();
  const found = new Map<string, Dep>();
  const visit = (dir: string) => {
    if (seen.has(dir)) return;
    seen.add(dir);
    const pkg = read(dir);
    if (!isWorkspace(dir) && (includePlatform || !(pkg.os || pkg.cpu))) {
      const dep = {
        name: pkg.name,
        version: pkg.version,
        license: licenseOf(pkg),
        url: sourceUrl(pkg),
      };
      found.set(`${dep.name}@${dep.version}`, dep);
    }
    const optionalPeer = (name: string) => pkg.peerDependenciesMeta?.[name]?.optional;
    const wanted: [string, boolean][] = [
      ...Object.keys(pkg.dependencies ?? {}).map((n): [string, boolean] => [n, true]),
      ...Object.keys(pkg.optionalDependencies ?? {}).map((n): [string, boolean] => [n, false]),
      ...Object.keys(pkg.peerDependencies ?? {})
        .filter((n) => !optionalPeer(n))
        .map((n): [string, boolean] => [n, false]),
    ];
    for (const [name, required] of wanted) {
      const target = resolve(dir, name);
      if (target) visit(target);
      else if (required) throw new Error(`${pkg.name}: dependency ${name} is not installed`);
    }
  };
  for (const root of roots) visit(root);
  return [...found.values()].sort(byName);
}

export function checkLicenses(
  runtime: Dep[],
  mitPackages: { workspace: string; deps: Dep[] }[],
): string[] {
  const errors = runtime
    .filter((d) => !isAllowed(d.license))
    .map((d) => `${d.name}@${d.version}: license ${d.license} is not in the allow-list`);
  for (const { workspace, deps } of mitPackages) {
    for (const d of deps.filter((d) => isCopyleft(d.license))) {
      errors.push(`${workspace} (MIT) depends on ${d.name}@${d.version} under ${d.license}`);
    }
  }
  return errors;
}

/** A Markdown table with padded columns, as Biome formats it (so `biome check` agrees). */
export function render(deps: Dep[], withVersion: boolean): string {
  const rows = [...deps]
    .sort(byName)
    .map((d) =>
      withVersion
        ? [`[\`${d.name}\`](${d.url})`, d.version, d.license]
        : [`[\`${d.name}\`](${d.url})`, d.license],
    );
  const head = withVersion ? ["Package", "Version", "License"] : ["Package", "License"];
  const widths = head.map((_, i) =>
    Math.max(3, ...[head, ...rows].map((r) => (r[i] ?? "").length)),
  );
  const line = (cells: string[]) =>
    `| ${cells.map((c, i) => c.padEnd(widths[i] ?? 0)).join(" | ")} |`;
  return [line(head), line(widths.map((w) => "-".repeat(w))), ...rows.map(line)].join("\n");
}

export function replaceBlock(doc: string, id: string, body: string): string {
  const start = `<!-- ${id}:start -->`;
  const end = `<!-- ${id}:end -->`;
  const from = doc.indexOf(start);
  const to = doc.indexOf(end);
  if (from < 0 || to < from) throw new Error(`${FILE}: missing ${start} … ${end} markers`);
  return `${doc.slice(0, from + start.length)}\n${body}\n${doc.slice(to)}`;
}

if (import.meta.main) {
  const readPkg = (dir: string): Pkg => JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  // Node-style lookup, which works for both the isolated and the hoisted linker.
  const resolve = (from: string, name: string): string | undefined => {
    for (let dir = from; ; dir = dirname(dir)) {
      const candidate = join(dir, "node_modules", name);
      if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
      if (dirname(dir) === dir) return undefined;
    }
  };
  const isWorkspace = (dir: string) => !dir.split(sep).includes("node_modules");

  const root = readPkg(".");
  const workspaces = (root as Pkg & { workspaces: string[] }).workspaces
    .flatMap((glob) => {
      const base = glob.replace(/\/\*$/, "");
      return readdirSync(base).map((name) => `${base}/${name}`);
    })
    .filter((dir) => existsSync(join(dir, "package.json")))
    .sort();
  const abs = (dir: string) => realpathSync(dir);

  const runtime = collect(workspaces.map(abs), readPkg, resolve, isWorkspace);
  const allRuntime = collect(workspaces.map(abs), readPkg, resolve, isWorkspace, true);
  const mitPackages = workspaces
    .filter((dir) => expectedLicense(`${dir}/`) === "MIT")
    .map((workspace) => ({
      workspace,
      deps: collect([abs(workspace)], readPkg, resolve, isWorkspace, true),
    }));

  // Dev tools: direct devDependencies only, minus anything that also ships at runtime.
  const shipped = new Set(runtime.map((d) => d.name));
  const dev = new Map<string, Dep>();
  for (const dir of [".", ...workspaces]) {
    for (const [name, spec] of Object.entries(readPkg(dir).devDependencies ?? {})) {
      if (spec.startsWith("workspace:") || shipped.has(name) || dev.has(name)) continue;
      const target = resolve(abs(dir), name);
      if (!target) throw new Error(`${dir}: devDependency ${name} is not installed`);
      const pkg = readPkg(target);
      dev.set(name, { name, version: pkg.version, license: licenseOf(pkg), url: sourceUrl(pkg) });
    }
  }

  const errors = checkLicenses(allRuntime, mitPackages);
  const current = readFileSync(FILE, "utf8").replace(/\r\n/g, "\n");
  const next = replaceBlock(
    replaceBlock(current, "runtime-dependencies", render(runtime, true)),
    "dev-dependencies",
    render([...dev.values()], false),
  );
  if (process.argv.includes("--write")) {
    writeFileSync(FILE, next);
    console.log(`${FILE} written`);
  } else if (next !== current) {
    errors.push(`${FILE} is out of date: run \`bun scripts/third-party-notices.ts --write\``);
  }
  for (const error of errors) console.error(error);
  if (errors.length > 0) process.exit(1);
  console.log("Third-party notices OK");
}
