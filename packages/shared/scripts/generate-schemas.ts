// SPDX-License-Identifier: AGPL-3.0-only
// Writes the JSON Schemas to `schemas/`. The test suite fails when they are stale.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { jsonSchemaFiles } from "../src/json-schema.ts";

const dir = join(import.meta.dirname, "../../../schemas");
for (const [name, content] of Object.entries(jsonSchemaFiles())) {
  writeFileSync(join(dir, name), content);
}
