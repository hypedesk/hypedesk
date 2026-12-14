// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { resolveSettings, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { clock, formatTime } from "../../../../src/features/panel/widgets/clock/index.tsx";
import { setLanguage } from "../../../../src/lib/i18n.ts";
import { fakeCore } from "../../../support/fake-core.ts";

afterEach(() => vi.useRealTimers());

const at = new Date(2026, 11, 7, 15, 4, 9);

test("24h format, with and without seconds", () => {
  expect(formatTime(at, { format: "24h", seconds: false }, "en")).toBe("15:04");
  expect(formatTime(at, { format: "24h", seconds: true }, "en")).toBe("15:04:09");
  expect(formatTime(new Date(2026, 0, 1, 0, 5), { format: "24h", seconds: false }, "en")).toBe(
    "00:05",
  );
});

test("12h format, with and without seconds", () => {
  expect(formatTime(at, { format: "12h", seconds: false }, "en")).toMatch(/^3:04\sPM$/);
  expect(formatTime(at, { format: "12h", seconds: true }, "en")).toMatch(/^3:04:09\sPM$/);
  expect(formatTime(new Date(2026, 0, 1, 0, 5), { format: "12h", seconds: false }, "en")).toMatch(
    /^12:05\sAM$/,
  );
});

const mount = async (settings = {}) => {
  const core = fakeCore();
  const Clock = clock.component;
  render(
    <WidgetHostProvider host={core.host}>
      <Clock
        instanceId="clock-1"
        settings={resolveSettings(clock, settings)}
        setSettings={() => {}}
      />
    </WidgetHostProvider>,
  );
  await core.open();
  return core;
};

test("shows local time and the stream uptime only while live", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(at);
  act(() => setLanguage("en"));
  const core = await mount({ seconds: true });
  expect(screen.getByText("15:04:09")).toBeTruthy();
  expect(screen.queryByText(/uptime/i)).toBeNull();
  core.frame("stats", {
    platform: "twitch",
    viewers: 1,
    updatedAt: at.getTime(),
    startedAt: at.getTime() - 3_723_000,
  });
  expect(screen.getByText("01:02:03")).toBeTruthy();
  expect(screen.getByText(/uptime/i)).toBeTruthy();
});

test("the uptime line can be turned off", async () => {
  const core = await mount({ uptime: false });
  core.frame("stats", {
    platform: "twitch",
    viewers: 1,
    updatedAt: Date.now(),
    startedAt: Date.now(),
  });
  expect(screen.queryByText(/uptime/i)).toBeNull();
});
