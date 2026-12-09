// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { jsonSchemaFiles } from "../src/json-schema.ts";

test("ChatMessage schema is draft 2020-12 with required fields", () => {
  const schema = JSON.parse(jsonSchemaFiles()["ChatMessage.schema.json"] ?? "{}");
  expect(schema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
  expect(schema.required).toEqual(
    expect.arrayContaining([
      "id",
      "platform",
      "sourceId",
      "user",
      "text",
      "fragments",
      "timestamp",
    ]),
  );
});
