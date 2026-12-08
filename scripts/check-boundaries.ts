// SPDX-License-Identifier: AGPL-3.0-only
// Enforces the monorepo boundaries (BRIEF §10 "Monorepo boundaries", #248):
// - relative imports never leave their package/app folder, or the root e2e/ folder (use
//   `@hypedesk/<name>` exports);
// - MIT packages never depend on AGPL code (apps/*, shared, ui), in imports or package.json;
// - apps/desktop never depends on apps/core (they talk over HTTP).
// Usage: bun scripts/check-boundaries.ts
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";

export type Pkg = { dir: string; name: string; license: string; deps: string[] };

const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
// `from "x"`, `import "x"`, `import("x")`, `require("x")`, `vi.mock("x")`.
const SPECIFIER = /(?:\bfrom|\bimport|\brequire|\bvi\.mock)\s*\(?\s*["']([^"'\n]+)["']/g;
const DESKTOP = "apps/desktop";
const CORE = "@hypedesk/core";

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
    const pkg = SOURCE.test(path) ? pkgs.find((p) => path.startsWith(`${p.dir}/`)) : undefined;
    if (!pkg) continue;
    const text = read(path);
    for (const m of text.matchAll(SPECIFIER)) {
      const spec = m[1] as string;
      const at = `${path}:${text.slice(0, m.index).split("\n").length}`;
      if (spec.startsWith(".")) {
        const target = posix.normalize(posix.join(posix.dirname(path), spec));
        if (!target.startsWith(`${pkg.dir}/`))
          errors.push(`${at}: "${spec}" leaves ${pkg.dir}; import it through its package name`);
      } else if (pkg.license === "MIT" && isAgpl(pkgName(spec))) {
        errors.push(`${at}: MIT package ${pkg.name} imports AGPL "${spec}"`);
      } else if (pkg.dir === DESKTOP && pkgName(spec) === CORE) {
        errors.push(`${at}: ${DESKTOP} imports "${spec}"; talk to the core over HTTP`);
      }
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
