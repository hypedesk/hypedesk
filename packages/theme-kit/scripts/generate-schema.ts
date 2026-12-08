// SPDX-License-Identifier: MIT
// Writes schemas/theme.schema.json. The test suite fails when it is stale.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { themeJsonSchema } from "../src/schema.ts";

writeFileSync(join(import.meta.dirname, "../../../schemas/theme.schema.json"), themeJsonSchema()); // boundary-ok: writes the published JSON Schema to the root schemas/ folder
