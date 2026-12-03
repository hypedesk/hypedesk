// SPDX-License-Identifier: AGPL-3.0-only
// The fixture harness itself runs on the Streamer.bot fixtures (apps/core/test/sources/streamerbot).
import { describe, expect, it } from "vitest";
import { withRaw } from "../src/index.ts";

describe("withRaw", () => {
  it("attaches the raw payload only in debug mode", () => {
    expect(withRaw(false, { a: 1 }, { x: 2 })).toEqual({ a: 1 });
    expect(withRaw(true, { a: 1 }, { x: 2 })).toEqual({ a: 1, raw: { x: 2 } });
  });
});
