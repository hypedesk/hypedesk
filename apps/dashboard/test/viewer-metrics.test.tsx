// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { WidgetHostProvider } from "@hypedesk/widget-sdk";
import { act, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { setLanguage } from "../src/i18n.ts";
import { viewerMetrics } from "../src/widgets/viewer-metrics/index.tsx";
import { fakeCore } from "./fake-core.ts";

afterEach(() => {
  vi.useRealTimers();
  act(() => setLanguage("en"));
  document.body.replaceChildren();
});

async function setup() {
  const core = fakeCore();
  const Widget = viewerMetrics.component;
  render(
    <WidgetHostProvider host={core.host}>
      <Widget instanceId="metrics-1" settings={{}} setSettings={() => {}} />
    </WidgetHostProvider>,
  );
  await core.open();
  return { core, panel: screen.getByRole("region", { name: "Viewer metrics" }) };
}

test("placeholders until the first stats arrive", async () => {
  const { panel } = await setup();
  expect(within(panel).getByTitle("Total viewers").textContent).toBe("—");
  expect(within(panel).getByTitle("Uptime not available yet").textContent).toBe("--:--:--");
  expect(within(panel).queryAllByRole("listitem")).toHaveLength(0);
});

test("viewers per platform in a fixed order and their total, with full numbers", async () => {
  const { core, panel } = await setup();
  core.frame("stats", { platform: "tiktok", viewers: 8100, updatedAt: 1 });
  core.frame("stats", { platform: "twitch", viewers: 124, updatedAt: 1 });
  core.frame("stats", { platform: "kick", viewers: 87, updatedAt: 1 });
  core.frame("stats", { platform: "twitch", viewers: 130, updatedAt: 2 });
  const rows = within(panel).getAllByRole("listitem");
  expect(rows.map((r) => r.textContent)).toEqual(["Twitch130", "Kick87", "TikTok8,100"]);
  expect(within(panel).getByTitle("TikTok viewers").textContent).toBe("8,100");
  expect(within(panel).getByTitle("Total viewers").textContent).toBe("8,317");
});

test("uptime counts from the earliest startedAt and ticks", async () => {
  const { core, panel } = await setup();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(10_000_000);
  core.frame("stats", {
    platform: "twitch",
    viewers: 1,
    updatedAt: 1,
    startedAt: 10_000_000 - 3_661_000,
  });
  core.frame("stats", {
    platform: "kick",
    viewers: 1,
    updatedAt: 1,
    startedAt: 10_000_000 - 60_000,
  });
  expect(within(panel).getByTitle("Live uptime").textContent).toBe("01:01:01");
  act(() => vi.advanceTimersByTime(1000));
  expect(within(panel).getByTitle("Live uptime").textContent).toBe("01:01:02");
});

test("follows the UI language", async () => {
  const { core } = await setup();
  core.frame("stats", { platform: "youtube", viewers: 1234, updatedAt: 1 });
  act(() => setLanguage("es"));
  const panel = screen.getByRole("region", { name: "Métricas de espectadores" });
  expect(within(panel).getByTitle("Espectadores en total").textContent).toBe("1234");
  expect(within(panel).getByRole("list", { name: "Espectadores por plataforma" })).toBeTruthy();
});
