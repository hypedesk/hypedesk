// SPDX-License-Identifier: AGPL-3.0-only
// A small valid widget for tests.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const widgetFiles = (
  id = "hello",
  over: Record<string, string | undefined> = {},
): Map<string, Buffer> => {
  const files: Record<string, string | undefined> = {
    "widget.json": JSON.stringify({
      id,
      name: "Hello",
      author: "HypeDesk",
      version: "1.0.0",
      license: "MIT",
    }),
    "widget.html": '<div id="x">{{title}}</div>',
    "widget.css": "#x{color:{{color}}}",
    "widget.js": 'window.TITLE = "{{title}}";',
    "fields.json": JSON.stringify({
      title: { type: "text", label: "Title", value: "Hi" },
      color: { type: "colorpicker", label: "Color", value: "#ffffff" },
      clip: { type: "video-input", label: "Clip", value: "" },
      widgetDuration: { type: "number", label: "Duration", value: 0 },
    }),
    "assets/a.png": "png",
    ...over,
  };
  return new Map(
    Object.entries(files)
      .filter((e): e is [string, string] => e[1] !== undefined)
      .map(([p, d]) => [p, Buffer.from(d)]),
  );
};

export const writeWidget = (dir: string, files: Map<string, Buffer>) => {
  for (const [path, data] of files) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), data);
  }
};
