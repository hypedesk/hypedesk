// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { proxiedOrigin } from "../../src/lib/dev-proxy.ts";

const CORE = "http://127.0.0.1:4848";

test("the dev server's own origin becomes the core's", () => {
  expect(proxiedOrigin("http://localhost:5173", "localhost:5173", CORE)).toBe(CORE);
  expect(proxiedOrigin("http://127.0.0.1:5174", "127.0.0.1:5174", CORE)).toBe(CORE);
  expect(proxiedOrigin("http://[::1]:5173", "[::1]:5173", CORE)).toBe(CORE);
});

test("a foreign origin is forwarded unchanged so the core rejects it", () => {
  expect(proxiedOrigin("https://evil.example", "localhost:5173", CORE)).toBe(
    "https://evil.example",
  );
  // Another local app on a different port.
  expect(proxiedOrigin("http://localhost:3000", "localhost:5173", CORE)).toBe(
    "http://localhost:3000",
  );
  // DNS rebinding: origin matches Host, but Host is not loopback.
  expect(proxiedOrigin("http://evil.example:5173", "evil.example:5173", CORE)).toBe(
    "http://evil.example:5173",
  );
});

test("a missing origin stays missing", () => {
  expect(proxiedOrigin(undefined, "localhost:5173", CORE)).toBeUndefined();
  expect(proxiedOrigin("http://localhost:5173", undefined, CORE)).toBe("http://localhost:5173");
});
