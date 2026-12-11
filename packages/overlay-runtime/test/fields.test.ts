// SPDX-License-Identifier: MIT
import { describe, expect, it } from "vitest";
import { type Fields, fieldsSchema, resolveFieldData } from "../src/index.ts";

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
  widgetDuration: { type: "number", label: "Duration", value: 8, min: 1 },
});

describe("fields.json", () => {
  it("accepts every field type", () => {
    expect(Object.keys(fields)).toHaveLength(14);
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
