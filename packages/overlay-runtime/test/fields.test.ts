// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import {
  checkValue,
  clampValue,
  type Field,
  type Fields,
  fieldsSchema,
  resolveFieldData,
} from "../src/index.ts";

const fields: Fields = fieldsSchema.parse({
  title: { type: "text", label: "Title", value: "Hello", group: "Text" },
  show: { type: "checkbox", label: "Show", value: true },
  color: { type: "colorpicker", label: "Color", value: "#ff0000" },
  size: { type: "number", label: "Size", value: 24, min: 8, max: 96 },
  volume: { type: "slider", label: "Volume", value: 50, min: 0, max: 100, step: 5 },
  align: {
    type: "dropdown",
    label: "Align",
    value: "left",
    options: { left: "Left", right: "Right" },
  },
  logo: { type: "image-input", label: "Logo", value: "assets/logo.png" },
  clip: { type: "video-input", label: "Clip", value: "" },
  sounds: { type: "sound-input", label: "Sounds", value: ["assets/a.mp3"], multiple: true },
  font: { type: "googleFont", label: "Font", value: "Roboto" },
  fontFile: { type: "font-input", label: "Font file", value: "library:pack/Title.otf" },
  test: { type: "button", label: "Test", value: "test" },
  state: { type: "hidden", value: { count: 1 } },
  box: { type: "rect", label: "Box", value: { x: 0, y: 70, width: 40, height: 30 } },
  widgetDuration: { type: "number", label: "Duration", value: 8, min: 1 },
});

describe("fields.json", () => {
  it.each([
    ["a bad color", { a: { type: "colorpicker", label: "A", value: "red;}" } }],
    ["a font that breaks out of CSS", { a: { type: "googleFont", label: "A", value: "x';}" } }],
    [
      "a media path leaving the folder",
      { a: { type: "image-input", label: "A", value: "../x.png" } },
    ],
    ["an absolute media path", { a: { type: "image-input", label: "A", value: "/etc/x.png" } }],
    [
      "a non-https media URL",
      { a: { type: "image-input", label: "A", value: "http://x.test/a.png" } },
    ],
    ["a name unusable as a {{placeholder}}", { "a b": { type: "text", label: "A", value: "" } }],
  ])("rejects %s", (_, input) => {
    expect(fieldsSchema.safeParse(input).success).toBe(false);
  });
});

describe("resolveFieldData", () => {
  it("puts valid data.json values over the defaults", () => {
    const { fieldData, errors } = resolveFieldData(fields, {
      title: "Hi",
      show: false,
      size: 48,
      align: "right",
      sounds: ["assets/a.mp3", "library:b.ogg"],
      removed: 1,
    });
    expect(errors).toEqual([]);
    expect(fieldData).toMatchObject({ title: "Hi", show: false, size: 48, align: "right" });
    expect(fieldData).not.toHaveProperty("removed");
    expect(fieldData.sounds).toEqual(["assets/a.mp3", "library:b.ogg"]);
  });

  it("keeps the default and reports each invalid value", () => {
    const { fieldData, errors } = resolveFieldData(fields, {
      size: 500,
      align: "center",
      color: "javascript:alert(1)",
      logo: "../../secret.png",
    });
    expect(fieldData).toMatchObject({
      size: 24,
      align: "left",
      color: "#ff0000",
      logo: "assets/logo.png",
    });
    expect(errors.map((e) => e.field).sort()).toEqual(["align", "color", "logo", "size"]);
  });
});

describe("font-input", () => {
  const f = fieldsSchema.parse({ font: { type: "font-input", label: "Font", value: "" } }).font;
  it("accepts font files and refuses other files", () => {
    const errors = (v: string) => f && resolveFieldData({ font: f }, { font: v }).errors;
    for (const ok of ["assets/a.ttf", "library:p/b.otf", "assets/d.woff2", ""])
      expect(errors(ok)).toEqual([]);
    expect(errors("assets/x.png")).toHaveLength(1);
  });
});

describe("rect", () => {
  const box = {
    type: "rect",
    label: "Box",
    value: { x: 10, y: 20, width: 30, height: 40, anchor: "bottom-center" },
  };
  const parse = (f: object) => fieldsSchema.safeParse({ box: f });
  const rect = fieldsSchema.parse({
    box: { ...box, resize: "width", lockAspect: true, min: { width: 5, height: 10 } },
  }).box as Field;

  it.each([
    ["a missing part", { x: 0, y: 0, width: 10 }],
    ["a box past the right edge", { x: 95, y: 0, width: 10, height: 10 }],
    ["an unknown anchor", { x: 0, y: 0, width: 10, height: 10, anchor: "middle" }],
  ])("rejects a default with %s", (_, value) => {
    expect(parse({ ...box, value }).success).toBe(false);
  });

  it("clamps a box into the viewport and to min, keeping the anchor", () => {
    expect(clampValue(rect, { x: -5, y: 90, width: 2, height: 400, anchor: "center" })).toEqual({
      x: 0,
      y: 0,
      width: 5,
      height: 100,
      anchor: "center",
    });
    expect(clampValue(rect, { x: 80, y: 50, width: 30, height: 20 })).toEqual({
      x: 70,
      y: 50,
      width: 30,
      height: 20,
      anchor: "bottom-center",
    });
    expect(checkValue(rect, clampValue(rect, { x: 99.9, y: 0, width: 66.7, height: 10 }))).toBe(
      undefined,
    );
  });

  it("resolves a clamped box into fieldData as an object", () => {
    const { fieldData, errors } = resolveFieldData(
      { box: rect },
      { box: { x: 90, y: 0, width: 20, height: 20 } },
    );
    expect(errors).toEqual([]);
    expect(fieldData.box).toEqual({ x: 80, y: 0, width: 20, height: 20, anchor: "bottom-center" });
  });
});
