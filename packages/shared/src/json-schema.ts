// SPDX-License-Identifier: AGPL-3.0-only
// JSON Schema export of the public zod schemas into `schemas/` (BRIEF §10).
import { z } from "zod";
import * as events from "./events.ts";

/** File name → file content, as written to `schemas/`. */
export function jsonSchemaFiles(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(events).map(([name, schema]) => [
      `${name}.schema.json`,
      `${JSON.stringify(z.toJSONSchema(schema), null, 2)}\n`,
    ]),
  );
}
