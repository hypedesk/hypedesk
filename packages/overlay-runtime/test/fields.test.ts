// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import {
  checkValue,
  clampValue,
  type Field,
  type Fields,
  fieldsSchema,
  RECT_ANCHORS,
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
  it("accepts every field type", () => {
    expect(Object.keys(fields)).toHaveLength(15);
  });

  it.each([
    ["an unknown type", { a: { type: "file", label: "A", value: "" } }],
    ["a default of the wrong type", { a: { type: "checkbox", label: "A", value: "yes" } }],
    ["a default out of range", { a: { type: "number", label: "A", value: 5, min: 10 } }],
    ["a slider without max", { a: { type: "slider", label: "A", value: 5, min: 0 } }],
    [
      "a dropdown default not in options",
      { a: { type: "dropdown", label: "A", value: "x", options: { y: "Y" } } },
    ],
    ["a bad color", { a: { type: "colorpicker", label: "A", value: "red;}" } }],
    ["a font that breaks out of CSS", { a: { type: "googleFont", label: "A", value: "x';}" } }],
    [
      "a media path leaving the folder",
      { a: { type: "image-input", label: "A", value: "../x.png" } },
    ],
    ["an absolute media path", { a: { type: "image-input", label: "A", value: "/etc/x.png" } }],
    [
      "a media file of the wrong kind",
      { a: { type: "sound-input", label: "A", value: "assets/x.png" } },
    ],
    [
      "a non-https media URL",
      { a: { type: "image-input", label: "A", value: "http://x.test/a.png" } },
    ],
    [
      "a list without multiple",
      { a: { type: "image-input", label: "A", value: ["assets/x.png"] } },
    ],
    ["a name unusable as a {{placeholder}}", { "a b": { type: "text", label: "A", value: "" } }],
    ["an unknown reserved widget* name", { widgetFoo: { type: "text", label: "A", value: "" } }],
    [
      "widgetDuration that is not a number",
      { widgetDuration: { type: "text", label: "A", value: "8" } },
    ],
  ])("rejects %s", (_, input) => {
    expect(fieldsSchema.safeParse(input).success).toBe(false);
  });

  it("accepts https and media library references", () => {
    const ok = fieldsSchema.safeParse({
      a: { type: "image-input", label: "A", value: "https://cdn.test/a.png" },
      b: { type: "video-input", label: "B", value: "library:alerts/follow.webm" },
    });
    expect(ok.success).toBe(true);
  });
});

describe("resolveFieldData", () => {
  it("returns the defaults without data.json", () => {
    const { fieldData, errors } = resolveFieldData(fields);
    expect(errors).toEqual([]);
    expect(fieldData).toMatchObject({
      title: "Hello",
      size: 24,
      widgetDuration: 8,
      state: { count: 1 },
    });
  });

  it("puts valid data.json values over the defaults", () => {
    const { fieldData, errors } = resolveFieldData(fields, {
      title: "Hi",
      show: false,
      size: 48,
      align: "right",
      sounds: ["assets/a.mp3", "library:b.ogg"],
    });
    expect(errors).toEqual([]);
    expect(fieldData).toMatchObject({ title: "Hi", show: false, size: 48, align: "right" });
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

  it("ignores values of fields that no longer exist and keeps buttons at their default", () => {
    const { fieldData, errors } = resolveFieldData(fields, { removed: 1, test: "other" });
    expect(fieldData).not.toHaveProperty("removed");
    expect(fieldData.test).toBe("test");
    expect(errors).toEqual([]);
  });
});

describe("font-input", () => {
  const f = fieldsSchema.parse({ font: { type: "font-input", label: "Font", value: "" } }).font;
  it.each(["assets/a.ttf", "library:p/b.otf", "assets/c.woff", "assets/d.woff2", ""])(
    "accepts %s",
    (v) => expect(f && resolveFieldData({ font: f }, { font: v }).errors).toEqual([]),
  );
  it("refuses other files", () => {
    expect(f && resolveFieldData({ font: f }, { font: "assets/x.png" }).errors).toHaveLength(1);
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

  it("accepts a box in percent with its options", () => {
    expect(rect).toMatchObject({ resize: "width", lockAspect: true, min: { width: 5 } });
    expect(parse({ ...box, value: { x: 0, y: 0, width: 100, height: 100 } }).success).toBe(true);
    expect(RECT_ANCHORS).toHaveLength(9);
  });

  it.each([
    ["a missing part", { x: 0, y: 0, width: 10 }],
    ["a part out of 0–100", { x: -1, y: 0, width: 10, height: 10 }],
    ["a box past the right edge", { x: 95, y: 0, width: 10, height: 10 }],
    ["an unknown anchor", { x: 0, y: 0, width: 10, height: 10, anchor: "middle" }],
    ["a string part", { x: "0", y: 0, width: 10, height: 10 }],
    ["an extra key", { x: 0, y: 0, width: 10, height: 10, z: 1 }],
  ])("rejects a default with %s", (_, value) => {
    expect(parse({ ...box, value }).success).toBe(false);
  });

  it("rejects a default smaller than min and an unknown resize", () => {
    expect(parse({ ...box, min: { width: 50 } }).success).toBe(false);
    expect(parse({ ...box, resize: "diagonal" }).success).toBe(false);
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

  it("leaves values it cannot read and other field types alone", () => {
    expect(clampValue(rect, "x")).toBe("x");
    expect(clampValue(rect, { x: Number.NaN, y: 0, width: 1, height: 1 })).toEqual({
      x: Number.NaN,
      y: 0,
      width: 1,
      height: 1,
    });
    const size = fields.size as Field;
    expect(clampValue(size, 500)).toBe(500);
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
