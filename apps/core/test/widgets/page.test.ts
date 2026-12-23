// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { fill, resolveMedia, widgetCsp, widgetPage } from "../../src/widgets/page.ts";

const data = {
  name: `</style><script>alert(1)</script>"'\``,
  color: "rgba(1, 2, 3, 0.5)",
  size: 42,
  on: true,
  font: "Open Sans",
};

test("fills placeholders escaped for HTML", () => {
  expect(fill("<p title='{{name}}'>{{ name }}</p>", data, "html")).toBe(
    "<p title='&lt;/style&gt;&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&#96;'>&lt;/style&gt;&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&#96;</p>",
  );
});

test("fills placeholders escaped for CSS: values cannot leave the declaration", () => {
  expect(fill("a{color:{{color}};font-family:'{{font}}';width:{{size}}px}", data, "css")).toBe(
    "a{color:rgba(1, 2, 3, 0.5);font-family:'Open Sans';width:42px}",
  );
  const css = fill("a{content:'{{name}}'}", data, "css");
  expect(css).toBe(
    "a{content:'\\3c /style\\3e \\3c script\\3e alert(1)\\3c /script\\3e \\22 \\27 \\60 '}",
  );
});

test("fills placeholders escaped for JS string literals; numbers and booleans stay bare", () => {
  const js = fill('const n = "{{name}}"; const s = {{size}}; const on = {{on}};', data, "js");
  expect(js).toBe(
    'const n = "\\u003c/style\\u003e\\u003cscript\\u003ealert\\u00281\\u0029\\u003c/script\\u003e\\u0022\\u0027\\u0060"; const s = 42; const on = true;',
  );
});

test("JS escaping splits an astral character into surrogates, never \\u1f600 (#518)", () => {
  const js = fill('const s = "{{e}}";', { e: "\u{1F600}" }, "js");
  expect(js).toBe('const s = "\\ud83d\\ude00";');
  expect(JSON.parse(js.replace("const s = ", "").replace(";", ""))).toBe("\u{1F600}");
});

test("leaves unknown placeholders alone", () => {
  expect(fill("{{missing}} {{size}}", data, "html")).toBe("{{missing}} 42");
});

test("resolves library media to the widget origin's /library path", () => {
  const fields = {
    video: { type: "video-input", label: "V", value: "" },
    sounds: { type: "sound-input", label: "S", value: [], multiple: true },
    title: { type: "text", label: "T", value: "library:x" },
  } as const;
  expect(
    resolveMedia(fields as never, {
      video: "library:alerts/my clip.webm",
      sounds: ["assets/a.mp3", "library:b.mp3"],
      title: "library:x",
    }),
  ).toEqual({
    video: "/library/alerts/my%20clip.webm",
    sounds: ["assets/a.mp3", "/library/b.mp3"],
    title: "library:x",
  });
});

test("CSP: same origin only, https: images; network adds https: scripts, styles and fonts", () => {
  const strict = widgetCsp(false, "127.0.0.1:4849");
  expect(strict).toContain("default-src 'none'");
  expect(strict).toContain("script-src 'self';");
  expect(strict).toContain("img-src 'self' data: https:");
  expect(strict).toContain("connect-src 'self' ws://127.0.0.1:4849");
  expect(strict).not.toMatch(/script-src[^;]*https:/);
  expect(strict).not.toContain("unsafe-eval");
  const network = widgetCsp(true, "127.0.0.1:4849");
  expect(network).toContain("script-src 'self' https:");
  expect(network).toMatch(/style-src[^;]*https:/);
  expect(network).toMatch(/font-src[^;]*https:/);
});

test("page loads the runtime before widget.js and embeds the instance safely", () => {
  const page = widgetPage(
    "<div id=x></div>",
    { instance: { id: "abc", name: "</script><b>", widgetId: "w" } },
    "es",
  );
  expect(page).toContain('<html lang="es">');
  expect(page.indexOf("/runtime.js")).toBeLessThan(page.indexOf("widget.js"));
  expect(page).toContain("\\u003c/script>\\u003cb>");
  expect(page).not.toContain("</script><b>");
});

test("fills the parts of an object field, e.g. a rect's {{box.x}}", () => {
  const box = { box: { x: 10, y: 20.5, width: 30, height: 40, anchor: "bottom-center" } };
  expect(
    fill(
      "#b{left:{{box.x}}%;top:{{ box.y }}%;width:{{box.width}}%;height:{{box.height}}%}",
      box,
      "css",
    ),
  ).toBe("#b{left:10%;top:20.5%;width:30%;height:40%}");
  expect(fill('<div data-anchor="{{box.anchor}}">', box, "html")).toBe(
    '<div data-anchor="bottom-center">',
  );
  expect(fill("{{box.z}} {{size.x}} {{box.constructor}}", { ...box, size: 1 }, "html")).toBe(
    "{{box.z}} {{size.x}} {{box.constructor}}",
  );
});
