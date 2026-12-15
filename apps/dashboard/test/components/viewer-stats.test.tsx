// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { WidgetHostProvider } from "@hypedesk/widget-sdk";
import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { ViewerStats } from "../../src/components/ViewerStats.tsx";
import { fakeCore } from "../support/fake-core.ts";

async function setup(props: { compact?: boolean; unified?: boolean }) {
  const core = fakeCore();
  render(
    <WidgetHostProvider host={core.host}>
      <ViewerStats {...props} />
    </WidgetHostProvider>,
  );
  await core.open();
  core.frame("stats", { platform: "tiktok", viewers: 8100, updatedAt: 1 });
  core.frame("stats", { platform: "twitch", viewers: 130, updatedAt: 1 });
}

test("full: labels, full numbers and the per-platform list", async () => {
  await setup({});
  expect(screen.getByTitle("Total viewers").textContent).toBe("8,230");
  expect(screen.getByTitle("TikTok viewers").textContent).toBe("8,100");
  expect(screen.getAllByRole("listitem").map((r) => r.textContent)).toEqual([
    "Twitch130",
    "TikTok8,100",
  ]);
  expect(screen.getByText("Viewers")).toBeTruthy();
});

test("compact: short numbers and no labels; unified: no per-platform list", async () => {
  await setup({ compact: true, unified: true });
  expect(screen.getByTitle("Total viewers").textContent).toBe("8.2K");
  expect(screen.queryByText("Viewers")).toBeNull();
  expect(screen.queryByRole("list")).toBeNull();
  expect(screen.getByTitle("Uptime not available yet").textContent).toBe("--:--:--");
});
