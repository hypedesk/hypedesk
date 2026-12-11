// SPDX-License-Identifier: MIT
import { z } from "zod";
import { fieldsSchema } from "./fields.ts";
import { widgetManifest } from "./widget.ts";

export * from "./fields.ts";
export type * from "./generated/events.ts";
export * from "./generated/runtime.ts";
export * from "./listeners.ts";
export * from "./protocol.ts";
export * from "./runtime.ts";
export * from "./session.ts";
export * from "./widget.ts";

const json = (schema: z.ZodType) =>
  `${JSON.stringify(z.toJSONSchema(schema, { io: "input" }), null, 2)}\n`;

/** `schemas/widget.schema.json` and `schemas/fields.schema.json`. */
export const widgetJsonSchemas = (): Record<string, string> => ({
  "widget.schema.json": json(widgetManifest),
  "fields.schema.json": json(fieldsSchema),
});
