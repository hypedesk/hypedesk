// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import {
  type CargoMetadata,
  cargoDeps,
  checkLicenses,
  collect,
  isAllowed,
  isCopyleft,
  type Pkg,
  render,
  replaceBlock,
  sourceUrl,
} from "../third-party-notices.ts";

describe("isAllowed", () => {
  it.each(["MIT", "ISC", "Apache-2.0", "MIT OR Apache-2.0", "(MIT AND BSD-3-Clause)", "OFL-1.1"])(
    "allows %s",
    (expr) => expect(isAllowed(expr)).toBe(true),
  );
  it.each(["GPL-3.0-only", "UNKNOWN", "MIT AND SSPL-1.0", "LGPL-3.0-or-later"])(
    "rejects %s",
    (expr) => expect(isAllowed(expr)).toBe(false),
  );
  it("takes extra ids for one ecosystem", () => {
    expect(isAllowed("MPL-2.0")).toBe(false);
    expect(isAllowed("MPL-2.0", ["MPL-2.0"])).toBe(true);
  });
});

describe("cargoDeps", () => {
  const pkg = (name: string, license: string | null, repository: string | null = null) => ({
    id: `${name}-id`,
    name,
    version: "1.0.0",
    license,
    repository,
  });
  const meta: CargoMetadata = {
    packages: [
      pkg("hypedesk", "AGPL-3.0-only"),
      pkg("tauri", "Apache-2.0 OR MIT", "https://github.com/tauri-apps/tauri"),
      pkg("old", "MIT/Apache-2.0"),
      pkg("builder", "MIT"),
      pkg("tester", "MIT"),
    ],
    resolve: {
      root: "hypedesk-id",
      nodes: [
        {
          id: "hypedesk-id",
          deps: [
            { pkg: "tauri-id", dep_kinds: [{ kind: null }] },
            { pkg: "builder-id", dep_kinds: [{ kind: "build" }] },
            { pkg: "tester-id", dep_kinds: [{ kind: "dev" }] },
          ],
        },
        { id: "tauri-id", deps: [{ pkg: "old-id", dep_kinds: [{ kind: null }] }] },
        { id: "old-id", deps: [] },
        { id: "builder-id", deps: [] },
        { id: "tester-id", deps: [] },
      ],
    },
  };
  it("lists the normal dependencies of the root crate, transitively, without the root", () => {
    expect(cargoDeps(meta)).toEqual([
      {
        name: "old",
        version: "1.0.0",
        license: "MIT OR Apache-2.0",
        url: "https://crates.io/crates/old",
      },
      {
        name: "tauri",
        version: "1.0.0",
        license: "Apache-2.0 OR MIT",
        url: "https://github.com/tauri-apps/tauri",
      },
    ]);
  });
});

describe("isCopyleft", () => {
  it.each(["GPL-3.0-only", "AGPL-3.0-or-later", "(GPL-2.0 AND MIT)"])("flags %s", (expr) =>
    expect(isCopyleft(expr)).toBe(true),
  );
  it.each(["MIT", "MIT OR GPL-3.0-only", "LGPL-3.0-only"])("does not flag %s", (expr) =>
    expect(isCopyleft(expr)).toBe(false),
  );
});

describe("sourceUrl", () => {
  it.each([
    [{ repository: "git+https://github.com/a/b.git" }, "https://github.com/a/b"],
    [{ repository: { url: "git://github.com/a/b.git" } }, "https://github.com/a/b"],
    [{ repository: "git@github.com:a/b.git" }, "https://github.com/a/b"],
    [{ repository: "github:a/b" }, "https://github.com/a/b"],
    [{ repository: "a/b" }, "https://github.com/a/b"],
    [{ homepage: "https://x.dev" }, "https://x.dev"],
    [{}, "https://www.npmjs.com/package/p"],
  ])("%j → %s", (fields, url) => {
    expect(sourceUrl({ name: "p", version: "1.0.0", ...fields })).toBe(url);
  });
});

// A fake install: dir → package.json, plus "dir:dep" → resolved dir.
function fakeTree(pkgs: Record<string, Pkg>, links: Record<string, string>) {
  return {
    read: (dir: string) => pkgs[dir] as Pkg,
    resolve: (from: string, name: string) => links[`${from}:${name}`],
  };
}

describe("collect", () => {
  const { read, resolve } = fakeTree(
    {
      "apps/a": {
        name: "@x/a",
        version: "0.0.0",
        dependencies: { "@x/b": "workspace:*", foo: "1" },
      },
      "packages/b": { name: "@x/b", version: "0.0.0", dependencies: { bar: "1" } },
      "nm/foo": {
        name: "foo",
        version: "1.0.0",
        license: "MIT",
        dependencies: { bar: "1" },
        optionalDependencies: { "foo-linux": "1", "foo-win": "1" },
        peerDependencies: { baz: "1", opt: "1" },
        peerDependenciesMeta: { opt: { optional: true } },
      },
      "nm/bar": { name: "bar", version: "2.0.0", license: { type: "ISC" } },
      "nm/baz": { name: "baz", version: "3.0.0", licenses: [{ type: "BSD-2-Clause" }] },
      "nm/foo-linux": { name: "foo-linux", version: "1.0.0", license: "MIT", os: ["linux"] },
    },
    {
      "apps/a:@x/b": "packages/b",
      "apps/a:foo": "nm/foo",
      "packages/b:bar": "nm/bar",
      "nm/foo:bar": "nm/bar",
      "nm/foo:baz": "nm/baz",
      "nm/foo:foo-linux": "nm/foo-linux",
      // foo-win is not installed on this platform; opt is an optional peer.
    },
  );
  const isWorkspace = (dir: string) => !dir.startsWith("nm/");

  it("walks runtime dependencies transitively, skipping workspaces and platform builds", () => {
    const deps = collect(["apps/a"], read, resolve, isWorkspace);
    expect(deps.map((d) => `${d.name}@${d.version} ${d.license}`)).toEqual([
      "bar@2.0.0 ISC",
      "baz@3.0.0 BSD-2-Clause",
      "foo@1.0.0 MIT",
    ]);
  });

  it("fails on a missing required dependency", () => {
    expect(() => collect(["nm/foo"], read, () => undefined, isWorkspace)).toThrow(
      /bar.*not installed/,
    );
  });

  it("still license-checks platform builds", () => {
    const { read: r, resolve: res } = fakeTree(
      {
        root: { name: "r", version: "0.0.0", optionalDependencies: { nat: "1" } },
        "nm/nat": { name: "nat", version: "1.0.0", license: "GPL-3.0-only", cpu: ["x64"] },
      },
      { "root:nat": "nm/nat" },
    );
    const deps = collect(["root"], r, res, isWorkspace);
    expect(deps).toEqual([]);
    expect(checkLicenses(collect(["root"], r, res, isWorkspace, true), [])).toEqual([
      "nat@1.0.0: license GPL-3.0-only is not in the allow-list",
    ]);
  });
});

describe("checkLicenses", () => {
  const dep = (name: string, license: string) => ({ name, version: "1.0.0", license, url: "" });
  it("reports licenses outside the allow-list and copyleft in MIT packages", () => {
    expect(
      checkLicenses(
        [dep("ok", "MIT"), dep("bad", "SSPL-1.0")],
        [{ workspace: "packages/widget-sdk", deps: [dep("gpl", "GPL-3.0-only")] }],
      ),
    ).toEqual([
      "bad@1.0.0: license SSPL-1.0 is not in the allow-list",
      "packages/widget-sdk (MIT) depends on gpl@1.0.0 under GPL-3.0-only",
    ]);
  });
});

describe("render and replaceBlock", () => {
  it("renders a sorted table aligned like Biome's Markdown formatter", () => {
    const table = render(
      [{ name: "foo", version: "1.0.0", license: "MIT", url: "https://f" }],
      true,
    );
    expect(table).toBe(
      [
        "| Package            | Version | License |",
        "| ------------------ | ------- | ------- |",
        "| [`foo`](https://f) | 1.0.0   | MIT     |",
      ].join("\n"),
    );
    const doc = "# T\n<!-- x:start -->\nold\n<!-- x:end -->\nhand-written\n";
    expect(replaceBlock(doc, "x", "new")).toBe(
      "# T\n<!-- x:start -->\nnew\n<!-- x:end -->\nhand-written\n",
    );
    expect(() => replaceBlock("no markers", "x", "new")).toThrow(/x:start/);
  });
});
