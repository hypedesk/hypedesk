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
const FONT = /^[^"'\;{}<>]+$/;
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
    case "hidden":
      return value === undefined ? "expected a value" : undefined;
  }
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
 * valid for its field, otherwise the field's default. Keys without a field are dropped; buttons
 * always keep their own value.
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
    const message = checkValue(f, data[name]);
    if (message) errors.push({ field: name, message });
    else fieldData[name] = data[name];
  }
  return { fieldData, errors };
}
