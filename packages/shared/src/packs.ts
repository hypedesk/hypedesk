// SPDX-License-Identifier: AGPL-3.0-only
// Asset packs (#281, BRIEF §6): the `pack.json` manifest of a local media pack and the template
// choice for an alert. The core and the alert overlay share `pickTemplate` and `resolveLayout`.
import { z } from "zod";
import { Platform, StreamEventType } from "./events.ts";

/** File types the core serves from a pack, by extension. */
export const PACK_FILE_TYPES = {
  webm: "video/webm",
  mp4: "video/mp4",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
} as const;

const KIND = {
  video: ["webm", "mp4"],
  image: ["png", "jpg", "jpeg", "gif", "webp"],
  audio: ["mp3", "ogg", "wav"],
  font: ["woff2", "ttf", "otf"],
} as const;

/** A relative path inside the pack folder: no `..`, no absolute or drive paths, no backslashes. */
const file = (kinds: (keyof typeof KIND)[]) => {
  const exts = kinds.flatMap((k) => KIND[k]);
  return z
    .string()
    .min(1)
    .max(260)
    .refine(
      (p) =>
        !p.startsWith("/") &&
        !/[\\:\0]/.test(p) &&
        p.split("/").every((s) => s !== "" && s !== "." && s !== ".."),
      { message: "Must be a relative path inside the pack folder" },
    )
    .refine((p) => (exts as string[]).includes(p.split(".").pop()?.toLowerCase() ?? ""), {
      message: `Allowed types: ${exts.join(", ")}`,
    })
    .meta({ description: `Path relative to the pack folder (${exts.join(", ")}).` });
};

const percent = z.number().min(0).max(100);
const animation = z.enum(["fade", "slide", "zoom", "none"]);

/** What an alert shows; a template sets it for both canvases, a canvas layout overrides it. */
const look = {
  media: file(["video", "image"])
    .optional()
    .meta({ description: "Background: WebM with alpha (its own audio plays too), or an image." }),
  sound: file(["audio"]).optional(),
  volume: z.number().min(0).max(1).optional().meta({ description: "Media and sound, 0–1." }),
  lines: z
    .array(
      z.object({
        text: z.string().max(500).meta({
          description:
            "Placeholders: {user}, {amount}, {giftName}, {message}, {recipient}, {reward}. Rendered as text, never HTML.",
        }),
        size: z.number().min(8).max(400).optional().meta({ description: "Font size in px." }),
        color: z
          .string()
          .regex(/^#[0-9a-fA-F]{3,8}$/)
          .optional(),
      }),
    )
    .max(5)
    .optional(),
  font: z
    .string()
    .regex(/^[\w -]{1,60}$/)
    .optional()
    .meta({ description: "A family from `fonts`." }),
  text: z
    .enum(["over", "below", "above"])
    .optional()
    .meta({ description: "Text lines relative to the media." }),
  textY: percent.optional().meta({
    description: "With `over`: vertical center of the text, in % of the media height.",
  }),
  in: animation.optional(),
  out: animation.optional(),
};

const place = {
  x: percent.optional().meta({ description: "Center of the alert, in % of the canvas width." }),
  y: percent.optional().meta({ description: "Center of the alert, in % of the canvas height." }),
  width: z.number().min(1).max(100).optional().meta({ description: "In % of the canvas width." }),
};

export const PackLayout = z.object({ ...look, ...place });
export type PackLayout = z.infer<typeof PackLayout>;

export const PackTemplate = z.object({
  type: StreamEventType,
  platform: Platform.optional().meta({ description: "Only for this platform." }),
  minAmount: z.number().nonnegative().optional().meta({
    description:
      "Amount tier, inclusive (e.g. TikTok diamonds). No amount on the event counts as 1.",
  }),
  maxAmount: z.number().nonnegative().optional(),
  durationMs: z.number().int().min(1000).max(60_000).optional().meta({
    description: "On screen time; defaults to the alert queue's duration.",
  }),
  ...look,
  horizontal: PackLayout.optional().meta({ description: "16:9 canvas (`?canvas=h`)." }),
  vertical: PackLayout.optional().meta({ description: "9:16 canvas (`?canvas=v`)." }),
});
export type PackTemplate = z.infer<typeof PackTemplate>;

export const AssetPack = z
  .object({
    $schema: z.string().optional(),
    name: z.string().min(1).max(100),
    author: z.string().max(200).optional(),
    license: z.string().max(2000).optional().meta({
      description: "License note of the pack's files, e.g. what the purchase allows.",
    }),
    fonts: z
      .array(
        z.object({
          family: z
            .string()
            .regex(/^[\w -]{1,60}$/)
            .meta({ description: "Name to use in `font`: letters, digits, spaces, - and _." }),
          file: file(["font"]),
        }),
      )
      .max(20)
      .optional(),
    alerts: z.array(PackTemplate).max(200).meta({
      description:
        "Templates per alert type. The first match wins; one with `platform` beats one without. No match: the text alert.",
    }),
  })
  .meta({ title: "HypeDesk asset pack (pack.json)" });
export type AssetPack = z.infer<typeof AssetPack>;

export const packJsonSchema = () =>
  `${JSON.stringify(z.toJSONSchema(AssetPack, { io: "input" }), null, 2)}\n`;

/**
 * The template for an event: same type, platform (if set) and amount tier; one with a platform
 * beats a generic one, then the first in order. Self-contained: the overlay ships its source.
 */
export function pickTemplate<
  T extends Pick<PackTemplate, "type" | "platform" | "minAmount" | "maxAmount">,
>(templates: T[], event: { type: string; platform: string; amount?: number }): T | undefined {
  const amount = event.amount ?? 1;
  const fits = templates.filter(
    (t) =>
      t.type === event.type &&
      (!t.platform || t.platform === event.platform) &&
      amount >= (t.minAmount ?? -Infinity) &&
      amount <= (t.maxAmount ?? Infinity),
  );
  return fits.find((t) => t.platform) ?? fits[0];
}

export type ResolvedLayout = PackLayout & Required<Pick<PackLayout, "x" | "y" | "width">>;

/**
 * The layout for a canvas: the canvas layout over the template over the defaults. The vertical
 * default keeps clear of TikTok's UI: top bar, right-hand buttons, comments and gift bar.
 * Self-contained: the overlay ships its source.
 */
export function resolveLayout(template: PackTemplate, canvas: "h" | "v"): ResolvedLayout {
  const { horizontal, vertical, ...rest } = template;
  const base = canvas === "v" ? { x: 44, y: 40, width: 70 } : { x: 50, y: 50, width: 40 };
  return { ...base, ...rest, ...(canvas === "v" ? vertical : horizontal) };
}
