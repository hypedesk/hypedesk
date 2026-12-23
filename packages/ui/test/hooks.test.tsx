// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { formatMoney, storage } from "@hypedesk/ui";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

test("storage survives blocked localStorage", () => {
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  });
  expect(storage.get("k")).toBeNull();
  expect(() => storage.set("k", "v")).not.toThrow();
});

test("formatMoney uses the currency, else 'N CODE'", () => {
  expect(formatMoney(5, "USD", "en")).toBe("$5.00");
  expect(formatMoney(1234, "coins", "en")).toBe("1,234 coins");
  expect(formatMoney(5, "", "en")).toBe("5");
});
