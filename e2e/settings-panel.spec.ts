// SPDX-License-Identifier: AGPL-3.0-only
// Settings as a full section (#343): it covers the dashboard area with a menu and one page. The
// other side panels keep their fixed width (#336), so the dashboard keeps most of the window.
import { expect, test } from "@playwright/test";

test("Settings covers the dashboard area with a menu and one page, and closes back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const view = page.getByRole("region", { name: "Settings" });
  const main = await page.locator(".hd-main").boundingBox();
  expect(await view.boundingBox()).toEqual(main);
  await view.getByRole("button", { name: "OBS connection" }).click();
  await expect(view.getByRole("heading", { level: 1 })).toHaveText("OBS connection");
  await expect(view.getByRole("heading", { level: 1 })).toBeFocused();
  // Nothing inside sticks out sideways: long URLs wrap.
  await view.getByRole("button", { name: "Browser sources" }).click();
  expect(await view.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(view).toBeHidden();
  await expect(page.locator(".hd-main > .hd-dashboard")).toBeVisible();
});

test("side panels keep their width and leave the dashboard usable at 1280", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const grid = page.locator(".hd-main > .hd-dashboard");
  const locked = await grid.boundingBox();
  await page.getByRole("button", { name: "Edit layout" }).click();
  // Entering edit mode keeps the grid's size: the catalog opens on demand (#375).
  expect(await grid.boundingBox()).toEqual(locked);
  await page.getByRole("button", { name: "Add widget" }).click();
  const panel = page.getByRole("complementary", { name: "Add widget" });
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox())?.width).toBeLessThanOrEqual(360);
  const dashboard = await page.locator(".hd-main > .hd-dashboard").boundingBox();
  expect(dashboard?.width).toBeGreaterThanOrEqual(900);
});
