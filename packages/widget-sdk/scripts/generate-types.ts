// SPDX-License-Identifier: MIT
// Generates TypeScript types for the event model from the MIT JSON Schemas in `schemas/`.
// The SDK must not import `@hypedesk/shared` (AGPL), so the schemas are the bridge.
// Usage: bun run --filter @hypedesk/widget-sdk types. A test fails when the output is stale.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

type Schema = Record<string, unknown>;

const schemasDir = join(import.meta.dirname, "../../../schemas"); // boundary-ok: generates types from the root schemas/ folder
export const outFile = join(import.meta.dirname, "../src/generated/events.ts");

const KNOWN = new Set([
  "$schema",
  "type",
  "properties",
  "required",
  "additionalProperties",
  "enum",
  "const",
  "oneOf",
  "items",
  "description",
  "minimum",
  "maximum",
  "propertyNames",
]);

const union = (members: string[]) => members.join(" | ");

/** JSON Schema (the subset zod emits for the event model) → TypeScript type expression. */
export function toTs(schema: Schema): string {
  for (const key of Object.keys(schema)) {
    if (!KNOWN.has(key)) throw new Error(`Unsupported JSON Schema keyword: ${key}`);
  }
  if (schema.enum) return union((schema.enum as unknown[]).map((v) => JSON.stringify(v)));
  if ("const" in schema) return JSON.stringify(schema.const);
  if (schema.oneOf) return union((schema.oneOf as Schema[]).map(toTs));
  if (Array.isArray(schema.type))
    return union((schema.type as string[]).map((type) => toTs({ type })));
  switch (schema.type) {
    case undefined:
      return "unknown";
    case "string":
    case "boolean":
      return schema.type;
    case "integer":
    case "number":
      return "number";
    case "array": {
      const item = toTs(schema.items as Schema);
      return item.includes("|") ? `(${item})[]` : `${item}[]`;
    }
    case "object": {
      // A string-keyed record (zod `z.record(z.string(), …)`).
      if (schema.propertyNames) {
        if (toTs(schema.propertyNames as Schema) !== "string")
          throw new Error("Record keys must be plain strings");
        return `Record<string, ${toTs(schema.additionalProperties as Schema)}>`;
      }
      if (schema.additionalProperties !== false) {
        throw new Error("Objects must set additionalProperties: false");
      }
      const required = new Set(schema.required as string[]);
      const props = Object.entries(schema.properties as Record<string, Schema>).map(
        ([name, prop]) => {
          const doc = prop.description ? `/** ${prop.description} */\n` : "";
          return `${doc}${name}${required.has(name) ? "" : "?"}: ${toTs(prop)};`;
        },
      );
      return `{\n${props.join("\n")}\n}`;
    }
    default:
      throw new Error(`Unsupported JSON Schema type: ${String(schema.type)}`);
  }
}

function format(code: string): string {
  const biome = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
  return execFileSync(process.execPath, [biome, "format", `--stdin-file-path=${outFile}`], {
    input: code,
    encoding: "utf8",
  });
}

export function generateEventTypes(): string {
  const out = [
    "// SPDX-License-Identifier: MIT",
    "// Generated from schemas/*.schema.json by scripts/generate-types.ts. Do not edit.",
  ];
  // Event-model schemas are the PascalCase files written by `shared` (one per exported type);
  // lowercase ones such as theme.schema.json belong to other packages.
  const files = readdirSync(schemasDir)
    .filter((f) => /^[A-Z]\w*\.schema\.json$/.test(f))
    .sort();
  for (const file of files) {
    const name = file.replace(".schema.json", "");
    const schema = JSON.parse(readFileSync(join(schemasDir, file), "utf8")) as Schema;
    if (schema.enum) {
      // Top-level enums also get a value list, e.g. for `z.enum(platformValues)` in settings.
      const values = `${name[0]?.toLowerCase()}${name.slice(1)}Values`;
      out.push(`export const ${values} = ${JSON.stringify(schema.enum)} as const;`);
      out.push(`export type ${name} = (typeof ${values})[number];`);
    } else {
      out.push(`export type ${name} = ${toTs(schema)};`);
    }
  }
  return format(`${out.join("\n")}\n`);
}

if (import.meta.main) writeFileSync(outFile, generateEventTypes());
