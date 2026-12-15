// SPDX-License-Identifier: AGPL-3.0-only
// Fixture harness (docs/fixtures.md): recorded payload in → unified items out, validated and snapshot-checked.
// Test-only: import from "@hypedesk/shared/testing", never from runtime code.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import {
  ChatMessage,
  MessageDeletion,
  Poll,
  StreamEvent,
  StreamInfoUpdate,
  ViewerStats,
} from "../events.ts";

export const Unified = z.union([
  ChatMessage,
  StreamEvent,
  MessageDeletion,
  ViewerStats,
  StreamInfoUpdate,
  Poll,
]);
export type Unified = z.infer<typeof Unified>;
/** A source normalizer: one upstream payload → zero, one or many unified items. */
export type Normalize = (payload: unknown) => Unified | Unified[] | undefined;

/** Every `*.json` fixture directly in `dir` (not `__snapshots__/`), sorted by name. */
export function loadFixtures(dir: string): { name: string; payload: unknown }[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((name) => ({ name, payload: JSON.parse(readFileSync(join(dir, name), "utf8")) }));
}

/** One test per fixture: the output must match the zod schemas and `dir/__snapshots__/<name>`. */
export function testFixtures(dir: string, normalize: Normalize): void {
  for (const { name, payload } of loadFixtures(dir)) {
    it(name, async () => {
      const out = [normalize(payload) ?? []].flat();
      for (const item of out) Unified.parse(item);
      await expect(`${JSON.stringify(out, null, 2)}\n`).toMatchFileSnapshot(
        join(dir, "__snapshots__", name),
      );
    });
  }
}
