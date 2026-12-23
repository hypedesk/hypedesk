// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import {
  checkFiles,
  MAX_WIDGET_BYTES,
  readFolder,
  readZip,
  WidgetFileError,
} from "../../src/widgets/files.ts";
import { makeZip } from "./zip.ts";

const text = (files: Map<string, Buffer>) =>
  Object.fromEntries([...files].map(([p, d]) => [p, d.toString()]));
const code = (run: () => unknown) => {
  try {
    run();
  } catch (e) {
    return e instanceof WidgetFileError ? e.code : String(e);
  }
  return "ok";
};

test("reads stored and deflated entries and strips a wrapping folder", () => {
  const zip = makeZip({
    "my-widget/": "",
    "my-widget/widget.json": "{}",
    "my-widget/assets/a.css": { data: "a{}", deflate: false },
    "__MACOSX/my-widget/._widget.json": "x",
    "my-widget/.DS_Store": "x",
  });
  expect(text(readZip(zip))).toEqual({ "widget.json": "{}", "assets/a.css": "a{}" });
});

test.each([
  "../evil.js",
  "a/../../evil.js",
  "/etc/evil.js",
  "C:/evil.js",
  "a\\..\\evil.js",
  "a//b.js",
])("blocks paths that leave the folder (zip-slip): %s", (name) => {
  expect(code(() => readZip(makeZip({ "widget.json": "{}", [name]: "x" })))).toBe("invalid_path");
});

test("refuses file types outside the allowlist", () => {
  expect(code(() => checkFiles([["run.exe", Buffer.from("x")]]))).toBe("file_type");
  expect(code(() => checkFiles([["page.php", Buffer.from("x")]]))).toBe("file_type");
});

test("refuses archives over the size limit before inflating, and lying sizes", () => {
  const big = makeZip({ "a.webm": { data: "x", declaredLength: MAX_WIDGET_BYTES + 1 } });
  expect(code(() => readZip(big))).toBe("too_large");
  const liar = makeZip({ "a.js": { data: "x".repeat(1000), declaredLength: 10 } });
  expect(code(() => readZip(liar))).toBe("invalid_zip");
  expect(code(() => readZip(Buffer.from("not a zip at all, sorry")))).toBe("invalid_zip");
});

test("accepts an empty compressed file (#518)", () => {
  expect(text(readZip(makeZip({ "a.js": "", "b.js": "x" })))).toEqual({ "a.js": "", "b.js": "x" });
});

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

test("reads a folder and refuses symbolic links", () => {
  const dir = mkdtempSync(join(tmpdir(), "hd-widget-"));
  dirs.push(dir);
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "widget.json"), "{}");
  writeFileSync(join(dir, "assets", "x.png"), "png");
  expect(text(readFolder(dir))).toEqual({ "widget.json": "{}", "assets/x.png": "png" });
  symlinkSync(join(dir, "widget.json"), join(dir, "link.json"));
  expect(code(() => readFolder(dir))).toBe("invalid_path");
});
