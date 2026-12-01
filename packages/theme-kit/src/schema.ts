// SPDX-License-Identifier: MIT
// Theme schema (BRIEF §6 "Themes"; spec details in issue #35).
import { z } from "zod";

const color = z.string().regex(/^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, {
  error: (issue) => `expected a hex color like #1B1C20, got ${JSON.stringify(issue.input)}`,
});
// Font names end up inside CSS: refuse anything that could break out of the declaration.
const fontFamily = z.string().regex(/^[^"'\\;{}<>]+$/, {
  error: "font name must not contain quotes, \\, ;, {, }, < or >",
});
const px = z.number().nonnegative();

export const themeSchema = z.strictObject({
  $schema: z.string().optional(),
  name: z.string().min(1),
  author: z.string().optional(),
  mode: z.enum(["dark", "light"]),
  tokens: z.strictObject({
    bg: z
      .strictObject({ app: color, panel: color, panelHeader: color, hover: color })
      .partial()
      .optional(),
    border: z.strictObject({ default: color }).partial().optional(),
    text: z.strictObject({ primary: color, secondary: color }).partial().optional(),
    accent: color.optional(),
    danger: color.optional(),
    warning: color.optional(),
    success: color.optional(),
    platform: z
      .strictObject({ twitch: color, kick: color, tiktok: color, youtube: color })
      .partial()
      .optional(),
    font: z
      .strictObject({ ui: fontFamily, mono: fontFamily, scale: z.number().positive() })
      .partial()
      .optional(),
    radius: z.strictObject({ panel: px, control: px }).partial().optional(),
    density: z.enum(["compact", "comfortable"]).optional(),
    overlay: z
      .strictObject({
        bg: color,
        messageBg: color,
        text: color,
        font: fontFamily,
        fontSize: z.number().positive(),
        radius: px,
      })
      .partial()
      .optional(),
  }),
  customCss: z.string().optional(),
});

export type Theme = z.infer<typeof themeSchema>;

export function themeJsonSchema(): string {
  return `${JSON.stringify(z.toJSONSchema(themeSchema), null, 2)}\n`;
}

export type ValidationResult = { ok: true; theme: Theme } | { ok: false; errors: string[] };

/** Validates a theme object, or the JSON text of one (paste, drag-and-drop, URL). */
export function validateTheme(input: unknown): ValidationResult {
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch (error) {
      return { ok: false, errors: [`invalid JSON: ${(error as Error).message}`] };
    }
  }
  const result = themeSchema.safeParse(input);
  if (result.success) return { ok: true, theme: result.data };
  return {
    ok: false,
    errors: result.error.issues.map(
      (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
    ),
  };
}
