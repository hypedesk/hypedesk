// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { useSourceLabel, useTimeFormat } from "../../src/lib/format.ts";
import { i18n } from "../../src/lib/i18n.ts";

afterEach(() => act(() => void i18n.changeLanguage("en")));

test("useTimeFormat is HH:mm in 24 hours and follows the language", () => {
  const { result } = renderHook(() => useTimeFormat());
  const evening = new Date(2026, 0, 1, 21, 5);
  expect(result.current.format(evening)).toBe("21:05");
  const before = result.current;
  act(() => void i18n.changeLanguage("es"));
  expect(result.current).not.toBe(before);
  expect(result.current.format(evening)).toBe("21:05");
});

test("useSourceLabel translates platform, kind and status", () => {
  const { result } = renderHook(() => useSourceLabel());
  expect(result.current({ platform: "twitch", kind: "streamerbot", status: "connected" })).toEqual({
    platform: i18n.t("platforms.twitch"),
    kind: i18n.t("sourceKinds.streamerbot"),
    status: i18n.t("connectionStatus.connected"),
  });
  expect(
    result.current({ platform: "twitch", kind: "streamerbot", status: "connected" }).platform,
  ).toBe("Twitch");
});
