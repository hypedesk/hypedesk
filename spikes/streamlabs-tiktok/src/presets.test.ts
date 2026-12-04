// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPreset, parseCategoryAnswer, savePreset } from "./presets";

const tmp = () => join(mkdtempSync(join(tmpdir(), "golive-")), "golive.json");
const results = [
  { full_name: "Just Dance 2022", game_mask_id: "a" },
  { full_name: "Just Cause 4", game_mask_id: "b" },
];

describe("presets", () => {
  test("round-trips title and category", () => {
    const path = tmp();
    savePreset({ title: "Prueba HypeDesk", category: { id: "a", name: "Just Dance 2022" } }, path);
    expect(loadPreset(path)).toEqual({ title: "Prueba HypeDesk", category: { id: "a", name: "Just Dance 2022" } });
  });

  test("a missing or broken file gives no preset", () => {
    expect(loadPreset(tmp())).toEqual({});
    const path = tmp();
    writeFileSync(path, "{not json");
    expect(loadPreset(path)).toEqual({});
  });

  test("drops unknown or malformed fields", () => {
    const path = tmp();
    writeFileSync(path, JSON.stringify({ title: 3, category: { id: "x" }, token: "nope" }));
    expect(loadPreset(path)).toEqual({});
  });
});

describe("category answer", () => {
  test("Enter keeps, '-' is Other, a number picks, text searches", () => {
    expect(parseCategoryAnswer("", results)).toEqual({ keep: true });
    expect(parseCategoryAnswer(null, results)).toEqual({ keep: true });
    expect(parseCategoryAnswer("-", results)).toEqual({ pick: { id: "", name: "Other" } });
    expect(parseCategoryAnswer("2", results)).toEqual({ pick: { id: "b", name: "Just Cause 4" } });
    expect(parseCategoryAnswer("3", results)).toEqual({ search: "3" });
    expect(parseCategoryAnswer("minecraft", results)).toEqual({ search: "minecraft" });
  });
});
