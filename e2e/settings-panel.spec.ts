// SPDX-License-Identifier: AGPL-3.0-only
// Settings panel width (#336): at 1280x800 the panel keeps its fixed width, whatever its content
// (long URLs, the theme JSON), so the dashboard keeps most of the window.
import { expect, test } from "@playwright/test";

test("the Settings panel keeps its width and leaves the dashboard usable at 1280", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Settings" });
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  expect(box?.width).toBeLessThanOrEqual(360);
  // Nothing inside sticks out sideways: long URLs wrap and the JSON scrolls in its own box.
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const dashboard = await page.locator(".hd-main > .hd-dashboard").boundingBox();
  expect(dashboard?.width).toBeGreaterThanOrEqual(900);
});
