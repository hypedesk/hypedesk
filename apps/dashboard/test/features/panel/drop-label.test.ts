// SPDX-License-Identifier: AGPL-3.0-only
// Drop zone labels (#376): the overlay says what a drop will do.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { dropLabelKey } from "../../../src/features/panel/Dashboard.tsx";
import en from "../../../src/lib/locales/en.json";
import es from "../../../src/lib/locales/es.json";

test("each drop zone maps to its label", () => {
  expect(dropLabelKey("content", "left")).toBe("dropZone.left");
  expect(dropLabelKey("content", "right")).toBe("dropZone.right");
  expect(dropLabelKey("content", "top")).toBe("dropZone.top");
  expect(dropLabelKey("content", "bottom")).toBe("dropZone.bottom");
  expect(dropLabelKey("content", "center")).toBe("dropZone.center");
  expect(dropLabelKey("header_space", "center")).toBe("dropZone.center");
  // An outer edge splits the whole layout on that side.
  expect(dropLabelKey("edge", "left")).toBe("dropZone.left");
});

test("a drop on a tab shows only the insertion line, no label", () => {
  expect(dropLabelKey("tab", "center")).toBeNull();
});

test("labels exist in English and Spanish", () => {
  expect(en.dropZone).toEqual({
    left: "Split left",
    right: "Split right",
    top: "Split up",
    bottom: "Split down",
    center: "Add as tab",
  });
  expect(Object.keys(es.dropZone).sort()).toEqual(Object.keys(en.dropZone).sort());
  for (const v of Object.values(es.dropZone)) expect(v).not.toBe("");
});

// Theme tokens only: `bun run lint` (scripts/check-colors.ts) rejects raw colors.
test("the label is decorative and still under reduced motion", () => {
  const css = readFileSync(
    `${import.meta.dirname}/../../../src/features/panel/dashboard.css`,
    "utf8",
  );
  const block = css.slice(
    css.indexOf("Drop zone labels (#376)"),
    css.indexOf("end drop zone labels"),
  );
  // Empty alt text keeps the label out of the accessibility tree.
  expect(block).toMatch(/content:\s*var\(--hd-drop-label\)\s*\/\s*""/);
  expect(block).toMatch(/prefers-reduced-motion: reduce\)\s*{[^}]*{\s*animation:\s*none/);
});
