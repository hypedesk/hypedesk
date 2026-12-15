// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { formatMoney, type Readable, storage, useNow, useStore } from "@hypedesk/ui";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

test("useStore follows the store", () => {
  let value = 1;
  const listeners = new Set<() => void>();
  const store: Readable<number> = {
    get: () => value,
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  const { result } = renderHook(() => useStore(store));
  expect(result.current).toBe(1);
  act(() => {
    value = 2;
    for (const l of listeners) l();
  });
  expect(result.current).toBe(2);
});

test("useNow ticks every interval", () => {
  vi.useFakeTimers({ now: 1000 });
  const { result } = renderHook(() => useNow(500));
  expect(result.current).toBe(1000);
  act(() => vi.advanceTimersByTime(500));
  expect(result.current).toBe(1500);
});

test("useNow pauses while inactive and catches up when it turns active", () => {
  vi.useFakeTimers({ now: 1000 });
  const { result, rerender } = renderHook(({ active }) => useNow(500, active), {
    initialProps: { active: false },
  });
  act(() => vi.advanceTimersByTime(2000));
  expect(result.current).toBe(1000);
  rerender({ active: true });
  expect(result.current).toBe(3000);
});

test("storage reads, writes and removes", () => {
  expect(storage.get("k")).toBeNull();
  storage.set("k", "v");
  expect(storage.get("k")).toBe("v");
  storage.set("k", null);
  expect(storage.get("k")).toBeNull();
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
