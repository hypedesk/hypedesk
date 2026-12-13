// SPDX-License-Identifier: MIT
// `fields.json` (the settings a widget exposes) and the `data.json` resolution (BRIEF §6, #307).
import { z } from "zod";

/** Media file types by input kind, by extension. */
export const MEDIA_TYPES = {
  "image-input": ["png", "jpg", "jpeg", "gif", "webp", "svg"],
  "video-input": ["webm", "mp4"],
  "sound-input": ["mp3", "ogg", "wav"],
  /** A font file for `@font-face` / `FontFace` (e.g. the fonts of a bought pack). */
  "font-input": ["ttf", "otf", "woff", "woff2"],
} as const;

const COLOR =
  /^(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(?:,\s*[\d.]+%?\s*)?\))$/;
// Values end up inside CSS and HTML: refuse anything that could break out.
const FONT = /^[^"';{}<>]+$/;
// Usable as a `{{name}}` placeholder and as a JS property.
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
/** Names starting with `widget` are reserved; these are the known ones. */
export const RESERVED_FIELDS = ["widgetDuration"] as const;

const label = z.string();
const group = z.string().optional().meta({ description: "Section of the settings form." });
const number = { value: z.number(), min: z.number().optional(), max: z.number().optional() };
const step = z.number().positive().optional();
const media = (type: keyof typeof MEDIA_TYPES) =>
  z.strictObject({
    type: z.literal(type),
    label,
    group,
    value: z.union([z.string(), z.array(z.string())]).meta({
      description: `"" for none; a path inside the widget folder (assets/x), "library:<path>" in the user's media library, or an https: URL (${MEDIA_TYPES[type].join(", ")}). A list when multiple.`,
    }),
    multiple: z.boolean().optional(),
  });

/** Where a `rect`'s content sits when it is smaller than the box (BRIEF §6, v25). */
export const RECT_ANCHORS = [
  "top-left",
  "top-center",
  "top-right",
  "center-left",
  "center",
  "center-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
] as const;
const percent = z.number().min(0).max(100);
const rectValue = z
  .strictObject({
    x: percent,
    y: percent,
    width: percent,
    height: percent,
    anchor: z.enum(RECT_ANCHORS).optional(),
  })
  .meta({
    description: "A box in percent (0–100) of the widget's viewport, from its top-left corner.",
  });
export type RectValue = z.infer<typeof rectValue>;
const rect = z.strictObject({
  type: z.literal("rect"),
  label,
  group,
  value: rectValue,
  resize: z
    .enum(["both", "width", "height", "none"])
    .optional()
    .meta({ description: "Which sizes the editor's handles may change (default both)." }),
  lockAspect: z.boolean().optional().meta({ description: "Resize keeps width/height." }),
  min: z
    .strictObject({ width: percent.optional(), height: percent.optional() })
    .optional()
    .meta({ description: "Smallest width and height, in percent." }),
});
// Rounding in the editor can push x + width a hair past 100.
const EDGE = 1e-9;

export const field = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), label, group, value: z.string() }),
  z.strictObject({ type: z.literal("checkbox"), label, group, value: z.boolean() }),
  z.strictObject({ type: z.literal("colorpicker"), label, group, value: z.string() }),
  z.strictObject({ type: z.literal("number"), label, group, ...number, step }),
  z.strictObject({
    type: z.literal("slider"),
    label,
    group,
    value: z.number(),
    min: z.number(),
    max: z.number(),
    step,
  }),
  z.strictObject({
    type: z.literal("dropdown"),
    label,
    group,
    value: z.string(),
    options: z.record(z.string(), z.string()).meta({ description: "Value → label." }),
  }),
  media("image-input"),
  media("video-input"),
  media("sound-input"),
  media("font-input"),
  z.strictObject({ type: z.literal("googleFont"), label, group, value: z.string() }),
  z.strictObject({
    type: z.literal("button"),
    label,
    group,
    value: z.string().meta({ description: "Sent as `widget-button` when clicked." }),
  }),
  rect,
  z.strictObject({ type: z.literal("hidden"), label: label.optional(), group, value: z.json() }),
]);
export type Field = z.infer<typeof field>;

const isMedia = (type: keyof typeof MEDIA_TYPES, ref: unknown): boolean => {
  if (typeof ref !== "string") return false;
  if (ref === "") return true;
  const ext = ref.split(/[?#]/)[0]?.split(".").pop()?.toLowerCase() ?? "";
  if (!(MEDIA_TYPES[type] as readonly string[]).includes(ext)) return false;
  if (/^https:\/\/[^/\s]+\/\S*$/.test(ref)) return true;
  const path = ref.startsWith("library:") ? ref.slice("library:".length) : ref;
  return (
    path.length <= 260 &&
    !/[\\:\0]/.test(path) &&
    path.split("/").every((s) => s !== "" && s !== "." && s !== "..")
  );
};

/** Why `value` is not valid for `f`, or undefined when it is. */
export function checkValue(f: Field, value: unknown): string | undefined {
  switch (f.type) {
    case "text":
    case "button":
      return typeof value === "string" ? undefined : "expected a string";
    case "checkbox":
      return typeof value === "boolean" ? undefined : "expected true or false";
    case "colorpicker":
      return typeof value === "string" && COLOR.test(value) ? undefined : "expected a color";
    case "googleFont":
      return typeof value === "string" && FONT.test(value) ? undefined : "expected a font name";
    case "number":
    case "slider":
      if (typeof value !== "number" || !Number.isFinite(value)) return "expected a number";
      if (f.min !== undefined && value < f.min) return `must be at least ${f.min}`;
      if (f.max !== undefined && value > f.max) return `must be at most ${f.max}`;
      return undefined;
    case "dropdown":
      return typeof value === "string" && Object.hasOwn(f.options, value)
        ? undefined
        : `expected one of ${Object.keys(f.options).join(", ")}`;
    case "image-input":
    case "video-input":
    case "sound-input":
    case "font-input": {
      const refs = f.multiple && Array.isArray(value) ? value : [value];
      return refs.every((r) => isMedia(f.type, r))
        ? undefined
        : `expected ${f.multiple ? "a list of " : ""}${MEDIA_TYPES[f.type].join("/")} files inside the widget or the library, or https: URLs`;
    }
    case "rect": {
      const r = rectValue.safeParse(value);
      if (!r.success) return "expected { x, y, width, height, anchor? } in percent (0–100)";
      const { x, y, width, height } = r.data;
      if (x + width > 100 + EDGE || y + height > 100 + EDGE) return "the box leaves the viewport";
      if (width < (f.min?.width ?? 0) || height < (f.min?.height ?? 0))
        return `must be at least ${f.min?.width ?? 0}×${f.min?.height ?? 0}`;
      return undefined;
    }
    case "hidden":
      return value === undefined ? "expected a value" : undefined;
  }
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

/**
 * `value` brought into range where that is meaningful: a `rect` is moved and sized into the
 * viewport and up to `min`, and gets the default's anchor when it has none. Anything else, or a
 * value of the wrong shape, comes back as it was for `checkValue` to judge.
 */
export function clampValue(f: Field, value: unknown): unknown {
  if (f.type !== "rect" || typeof value !== "object" || value === null) return value;
  const v = value as Record<string, unknown>;
  const { x, y, width: w, height: h } = v;
  const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  if (!finite(x) || !finite(y) || !finite(w) || !finite(h)) return value;
  const width = clamp(w, Math.min(f.min?.width ?? 0, 100), 100);
  const height = clamp(h, Math.min(f.min?.height ?? 0, 100), 100);
  const anchor = v.anchor ?? f.value.anchor;
  return {
    ...v,
    x: clamp(x, 0, 100 - width),
    y: clamp(y, 0, 100 - height),
    width,
    height,
    ...(anchor === undefined ? {} : { anchor }),
  };
}

export const fieldsSchema = z
  .record(z.string().regex(NAME), field)
  .superRefine((fields, ctx) => {
    for (const [name, f] of Object.entries(fields)) {
      const issue = (message: string) => ctx.addIssue({ code: "custom", path: [name], message });
      if (name.startsWith("widget") && !(RESERVED_FIELDS as readonly string[]).includes(name))
        issue(`"${name}" is reserved (names starting with "widget")`);
      if (name === "widgetDuration" && (typeof f.value !== "number" || f.value < 0))
        issue("widgetDuration is a number of seconds");
      const error = checkValue(f, f.value);
      if (error) issue(`default value: ${error}`);
    }
  })
  .meta({ description: "The settings of an overlay widget, by field name (BRIEF §6)." });
export type Fields = z.infer<typeof fieldsSchema>;

export type FieldData = Record<string, unknown>;

/**
 * `fieldData` for a widget: each value from `data` (data.json or an instance's settings) when it is
 * valid for its field (after `clampValue`), otherwise the field's default. Keys without a field are
 * dropped; buttons always keep their own value.
 */
export function resolveFieldData(
  fields: Fields,
  data: Record<string, unknown> = {},
): { fieldData: FieldData; errors: { field: string; message: string }[] } {
  const fieldData: FieldData = {};
  const errors: { field: string; message: string }[] = [];
  for (const [name, f] of Object.entries(fields)) {
    fieldData[name] = f.value;
    if (f.type === "button" || !Object.hasOwn(data, name)) continue;
    const value = clampValue(f, data[name]);
    const message = checkValue(f, value);
    if (message) errors.push({ field: name, message });
    else fieldData[name] = value;
  }
  return { fieldData, errors };
}
