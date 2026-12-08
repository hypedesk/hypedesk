// SPDX-License-Identifier: MIT
// Writes schemas/layout.schema.json. The test suite fails when it is stale.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { layoutJsonSchema } from "../src/layout.ts";

writeFileSync(join(import.meta.dirname, "../../../schemas/layout.schema.json"), layoutJsonSchema()); // boundary-ok: writes the published JSON Schema to the root schemas/ folder
