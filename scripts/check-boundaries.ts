// SPDX-License-Identifier: AGPL-3.0-only
// Enforces the monorepo boundaries (BRIEF §10 "Monorepo boundaries", #248):
// - relative imports never leave their package/app folder, or the root e2e/ folder (use
//   `@hypedesk/<name>` exports);
// - MIT packages never depend on AGPL code (apps/*, shared, ui), in imports or package.json;
// - apps/desktop never depends on apps/core (they talk over HTTP);
// - dashboard layers (docs/ARCHITECTURE.md): `features/X` never imports `features/Y`,
//   `components` imports neither `features` nor `app`, `lib` imports none of `components`,
//   `features`, `app`; and `apps/dashboard/src/` holds no files besides its entry points;
// - file paths built from `import.meta.url` / `import.meta.dirname` / `__dirname` with relative
//   literals never leave the package either.
// A line that must cross on purpose carries `// boundary-ok: <reason>`.
// Limits: a regex scan, not a parser. Comments are stripped, strings are not, so an import-looking
// string literal counts; a regex literal holding a quote can hide the rest of its line; paths
// built from variables, `process.cwd()` or non-leading literals are not followed.
// Usage: bun scripts/check-boundaries.ts
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";

export type Pkg = { dir: string; name: string; license: string; deps: string[] };

const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
// `from "x"`, `import "x"`, `import("x")`, `require("x")`, `vi.mock|doMock|importActual|importMock("x")`.
const SPECIFIER =
  /(?:\bfrom|\bimport|\brequire|\bvi\.(?:mock|doMock|importActual|importMock))\s*\(?\s*["']([^"'\n]+)["']/g;
// File paths built from the module's own location: `new URL("../x", import.meta.url)` and
// `join|resolve(import.meta.dirname|import.meta.dir|__dirname, "../x", "y")` (leading literals).
const LITERALS = `((?:["'][^"'\\n]*["']\\s*,?\\s*)+)`;
const PATH = new RegExp(
  `new\\s+URL\\(\\s*${LITERALS},\\s*import\\.meta\\.url|\\b(?:join|resolve)\\(\\s*(?:import\\.meta\\.dirname|import\\.meta\\.dir|__dirname)\\s*,\\s*${LITERALS}`,
  "g",
);
// A line that must cross the boundary on purpose says why: `// boundary-ok: <reason>`.
const MARKER = "boundary-ok";
const MARKER_WITH_REASON = /boundary-ok:\s*\w/;
// Comments become spaces (newlines kept, so offsets and line numbers hold); strings stay.
const TOKENS =
  /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
export const stripComments = (text: string) =>
  text.replace(TOKENS, (match, string?: string) => string ?? match.replace(/[^\n]/g, " "));
const DESKTOP = "apps/desktop";
const CORE = "@hypedesk/core";
const DASHBOARD_SRC = "apps/dashboard/src/";
const DASHBOARD_ROOT_FILES = ["main.tsx", "index.ts", "vite-env.d.ts"];
// `app`, `components`, `lib`, `features/<name>`, or `root` for the entry points.
const layerOf = (path: string) => {
  const parts = path.slice(DASHBOARD_SRC.length).split("/");
  if (parts.length === 1) return "root";
  return parts[0] === "features" ? `features/${parts[1]}` : (parts[0] as string);
};
const FORBIDDEN: Record<string, (to: string) => boolean> = {
  components: (to) => to === "app" || to.startsWith("features/"),
  lib: (to) => to === "app" || to === "components" || to.startsWith("features/"),
};
// The layer rule broken by an import from `from` to `to`, if any.
const layerError = (from: string, to: string) => {
  if (!from.startsWith(DASHBOARD_SRC) || !to.startsWith(DASHBOARD_SRC)) return undefined;
  const [a, b] = [layerOf(from), layerOf(to)];
  const crossFeature = a.startsWith("features/") && b.startsWith("features/") && a !== b;
  if (crossFeature || FORBIDDEN[a]?.(b)) return `dashboard layer ${a} must not import ${b}`;
  return undefined;
};

// Root folders that are not packages but follow the same import rules. `e2e/` is the cross-app
// integration area: it may import any workspace package, but only by name.
export const AREAS: Pkg[] = [{ dir: "e2e", name: "e2e", license: "AGPL-3.0-only", deps: [] }];

const pkgName = (spec: string) => spec.split("/").slice(0, 2).join("/");

export function checkBoundaries(
  pkgs: Pkg[],
  paths: string[],
  read: (path: string) => string,
): string[] {
  const byName = new Map(pkgs.map((p) => [p.name, p]));
  // Fail closed: any `@hypedesk/*` that is not a known MIT package counts as product code.
  const isAgpl = (name: string) =>
    name.startsWith("@hypedesk/") && byName.get(name)?.license !== "MIT";
  const errors: string[] = [];

  for (const pkg of pkgs) {
    for (const dep of pkg.deps) {
      if (pkg.license === "MIT" && isAgpl(dep))
        errors.push(`${pkg.dir}/package.json: MIT package ${pkg.name} depends on AGPL ${dep}`);
      if (pkg.dir === DESKTOP && dep === CORE)
        errors.push(
          `${pkg.dir}/package.json: ${DESKTOP} depends on ${CORE}; talk to the core over HTTP`,
        );
    }
  }

  for (const path of paths) {
    const name = path.startsWith(DASHBOARD_SRC) ? path.slice(DASHBOARD_SRC.length) : undefined;
    if (name && !name.includes("/") && !DASHBOARD_ROOT_FILES.includes(name))
      errors.push(
        `${path}: no new files in ${DASHBOARD_SRC}; move it into app, features, components or lib`,
      );
  }

  for (const path of paths) {
    const pkg = SOURCE.test(path) ? pkgs.find((p) => path.startsWith(`${p.dir}/`)) : undefined;
    if (!pkg) continue;
    const raw = read(path);
    const lines = raw.split("\n");
    const text = stripComments(raw);
    const lineOf = (index: number) => text.slice(0, index).split("\n").length;
    const report = (index: number, error: string) => {
      const line = lineOf(index);
      const marked = lines[line - 1] ?? "";
      if (!marked.includes(MARKER)) errors.push(`${path}:${line}: ${error}`);
      else if (!MARKER_WITH_REASON.test(marked))
        errors.push(`${path}:${line}: "${MARKER}" needs a reason: "${MARKER}: <why>"`);
    };
    const resolve = (rel: string) => posix.normalize(posix.join(posix.dirname(path), rel));
    const leaves = (rel: string) => {
      const target = resolve(rel);
      return target !== pkg.dir && !target.startsWith(`${pkg.dir}/`);
    };

    for (const m of text.matchAll(SPECIFIER)) {
      const spec = m[1] as string;
      if (spec.startsWith(".")) {
        if (leaves(spec))
          report(m.index, `"${spec}" leaves ${pkg.dir}; import it through its package name`);
        const layer = layerError(path, resolve(spec));
        if (layer) report(m.index, `"${spec}": ${layer}`);
      } else if (pkg.license === "MIT" && isAgpl(pkgName(spec))) {
        report(m.index, `MIT package ${pkg.name} imports AGPL "${spec}"`);
      } else if (pkg.dir === DESKTOP && pkgName(spec) === CORE) {
        report(m.index, `${DESKTOP} imports "${spec}"; talk to the core over HTTP`);
      }
    }
    for (const m of text.matchAll(PATH)) {
      const rel = posix.join(
        ...[...(m[1] ?? m[2] ?? "").matchAll(/["']([^"']*)["']/g)].map((s) => s[1] as string),
      );
      if (rel.startsWith(".") && leaves(rel))
        report(m.index, `path "${rel}" leaves ${pkg.dir}; export what you need from its package`);
    }
  }
  return errors;
}

// Every workspace package, from the root package.json `workspaces` globs (`dir/*` only).
export function readPkgs(): Pkg[] {
  const { workspaces } = JSON.parse(readFileSync("package.json", "utf8")) as {
    workspaces: string[];
  };
  return workspaces.flatMap((glob) => {
    const parent = glob.replace(/\/\*$/, "");
    return readdirSync(parent)
      .map((child) => `${parent}/${child}`)
      .filter((dir) => existsSync(`${dir}/package.json`))
      .map((dir) => {
        const json = JSON.parse(readFileSync(`${dir}/package.json`, "utf8"));
        const deps = [
          "dependencies",
          "devDependencies",
          "peerDependencies",
          "optionalDependencies",
        ].flatMap((field) => Object.keys(json[field] ?? {}));
        return { dir, name: json.name, license: json.license, deps };
      });
  });
}

if (import.meta.main) {
  // Tracked plus new untracked files, honouring .gitignore.
  const paths = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
  })
    .split("\n")
    .filter((path) => path && existsSync(path)); // skip deleted-but-staged files
  const errors = checkBoundaries([...readPkgs(), ...AREAS], paths, (path) =>
    readFileSync(path, "utf8"),
  );
  for (const error of errors) console.error(error);
  if (errors.length > 0) process.exit(1);
  console.log("Monorepo boundaries hold");
}
