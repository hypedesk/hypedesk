// SPDX-License-Identifier: MIT
// `widget.json`, the overlay widget manifest (BRIEF §6 "Overlay widgets", #307).
// No canvases: a widget is added several times as instances, each with its own settings and URL,
// and the user sizes the browser source in OBS (#312, #313).
import { z } from "zod";

export const widgetManifest = z.strictObject({
  $schema: z.string().optional(),
  id: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,63}$/)
    .meta({ description: "Folder-safe slug: lowercase letters, digits and dashes." }),
  name: z.string().min(1),
  author: z.string().min(1),
  version: z
    .string()
    .regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/)
    .meta({ description: "Semantic version, e.g. 1.2.0." }),
  license: z.string().min(1).meta({
    description:
      "A note on what the widget and its assets allow, e.g. MIT or the terms of a bought pack.",
  }),
  description: z.string().optional(),
  permissions: z
    .strictObject({
      network: z.boolean().default(false).meta({
        description: "May load scripts, styles and fonts from https: (CDNs, Google Fonts).",
      }),
    })
    .default({ network: false }),
});

export type WidgetManifest = z.infer<typeof widgetManifest>;
