// SPDX-License-Identifier: AGPL-3.0-only
// Writes the published JSON Schemas to `schemas/` from the zod sources of shared, theme-kit and
// widget-sdk, and the widget SDK's event types from them (#252). It lives at the root because
// `schemas/` is MIT and must not depend on AGPL `@hypedesk/shared` (BRIEF §10). CI fails when the
// committed output is stale.
// The SDK must not import `@hypedesk/shared` (AGPL), so the schemas are the bridge for its types.
// Also bundles the overlay runtime into `RUNTIME_SCRIPT` (#309).
// Usage: bun run gen:schemas
import { execFileSync } from "node:child_process";
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { widgetJsonSchemas } from "@hypedesk/overlay-runtime";
import { jsonSchemaFiles, packJsonSchema } from "@hypedesk/shared";
import { themeJsonSchema } from "@hypedesk/theme-kit";
import { layoutJsonSchema } from "@hypedesk/widget-sdk/layout";

type Schema = Record<string, unknown>;

const schemasDir = join(import.meta.dirname, "../schemas");
// The MIT packages that need the event types get their own copy (neither may import shared).
const typesFiles = ["widget-sdk", "overlay-runtime"].map((pkg) =>
  join(import.meta.dirname, `../packages/${pkg}/src/generated/events.ts`),
);

const runtimeFile = join(
  import.meta.dirname,
  "../packages/overlay-runtime/src/generated/runtime.ts",
);

/** The overlay runtime bundled for the browser (#309), as the `RUNTIME_SCRIPT` string module. */
function runtimeScript(): string {
  // `bun build` (this script runs under Bun) prints the bundle to stdout.
  const js = execFileSync(
    process.execPath,
    ["build", "packages/overlay-runtime/src/browser.ts", "--target=browser", "--format=iife"],
    { cwd: join(import.meta.dirname, ".."), encoding: "utf8" },
  );
  return format(
    [
      "// SPDX-License-Identifier: MIT",
      "// Generated from src/browser.ts by scripts/gen-schemas.ts. Do not edit.",
      "// biome-ignore-all lint: a bundled string, not source.",
      "/** The runtime every widget page loads, served at `/runtime.js`. */",
      `export const RUNTIME_SCRIPT = ${JSON.stringify(js)};`,
      "",
    ].join("\n"),
    runtimeFile,
  );
}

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
  "minLength",
  "maxLength",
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

function format(code: string, path = typesFiles[0]): string {
  const biome = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
  return execFileSync(process.execPath, [biome, "format", `--stdin-file-path=${path}`], {
    input: code,
    encoding: "utf8",
  });
}

/** Event types for the widget SDK from the event-model schema files (file name → content). */
export function generateEventTypes(eventSchemas: Record<string, string>): string {
  const out = [
    "// SPDX-License-Identifier: MIT",
    "// Generated from the @hypedesk/shared JSON Schemas by scripts/gen-schemas.ts. Do not edit.",
  ];
  for (const file of Object.keys(eventSchemas).sort()) {
    const name = file.replace(".schema.json", "");
    const schema = JSON.parse(eventSchemas[file] as string) as Schema;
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

/** Every file in `schemas/`: the event model (PascalCase, one per type), theme, layout, asset pack, overlay widget. */
export function schemaFiles(): Record<string, string> {
  return {
    ...jsonSchemaFiles(),
    "theme.schema.json": themeJsonSchema(),
    "layout.schema.json": layoutJsonSchema(),
    "pack.schema.json": packJsonSchema(),
    ...widgetJsonSchemas(),
  };
}

if (import.meta.main) {
  const files = schemaFiles();
  // A schema whose type was removed must not linger.
  for (const f of readdirSync(schemasDir).filter((f) => f.endsWith(".schema.json"))) {
    if (!(f in files)) rmSync(join(schemasDir, f));
  }
  for (const [name, content] of Object.entries(files))
    writeFileSync(join(schemasDir, name), content);
  const types = generateEventTypes(jsonSchemaFiles());
  for (const file of typesFiles) writeFileSync(file, types);
  writeFileSync(runtimeFile, runtimeScript());
}
