// SPDX-License-Identifier: AGPL-3.0-only
// App navigation (BRIEF §6 v26, #438): the rail switches sections by URL while the Panel stays
// mounted, so the stream never stops. Sections cover the main area with a menu and one page (#343);
// the other side panels keep their fixed width (#336).
import { expect, test } from "@playwright/test";
import { emit, twitchChat, uid } from "./fake.ts";

test("switching sections keeps the Panel's chat, scroll and selection, and Back returns", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const first = uid("nav-first");
  await emit(request, "streamerbot", "Twitch.ChatMessage.json", twitchChat(uid("tw"), first));
  for (let i = 0; i < 40; i++)
    await emit(
      request,
      "streamerbot",
      "Twitch.ChatMessage.json",
      twitchChat(uid("tw"), uid("nav")),
    );
  await page.goto("/");
  const log = page.getByRole("log", { name: "Unified chat" });
  const row = log.locator("article", { hasText: first });
  // Scrolled up to an old message and selected it.
  await log.evaluate((el) => {
    el.scrollTop = 0;
  });
  await row.click();
  await expect(row).toHaveAttribute("aria-current", "true");
  const scroll = await log.evaluate((el) => el.scrollTop);

  const rail = page.getByRole("navigation", { name: "Sections" });
  await rail.getByRole("link", { name: "Alerts & overlays" }).click();
  await expect(page).toHaveURL(/\/overlays$/);
  await expect(page.getByRole("region", { name: "Alerts & overlays" })).toBeVisible();
  await expect(log).toBeHidden();
  // The stream keeps flowing into the hidden Panel.
  const away = uid("nav-away");
  await emit(request, "streamerbot", "Twitch.ChatMessage.json", twitchChat(uid("tw"), away));

  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(log).toBeVisible();
  await expect(row).toHaveAttribute("aria-current", "true");
  expect(await log.evaluate((el) => el.scrollTop)).toBe(scroll);
  await log.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(log.locator("article", { hasText: away })).toBeVisible();

  // Forward, a reload of a deep link and Ctrl+1 all land where they say.
  await page.goForward();
  await expect(page).toHaveURL(/\/overlays$/);
  await page.goto("/settings/theme");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Theme");
  await page.keyboard.press("Control+1");
  await expect(page).toHaveURL(/\/$/);
  await expect(log).toBeVisible();
});

test("Settings covers the main area with a menu and one page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const view = page.getByRole("region", { name: "Settings" });
  const main = await page.locator(".hd-main").boundingBox();
  expect(await view.boundingBox()).toEqual(main);
  await view.getByRole("link", { name: "OBS connection" }).click();
  await expect(page).toHaveURL(/\/settings\/obs$/);
  await expect(view.getByRole("heading", { level: 1 })).toHaveText("OBS connection");
  await expect(view.getByRole("heading", { level: 1 })).toBeFocused();
  // Nothing inside sticks out sideways: long URLs wrap.
  await view.getByRole("link", { name: "Browser sources" }).click();
  expect(await view.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // A section is a place, not a dialog: Escape stays.
  await page.keyboard.press("Escape");
  await expect(view).toBeVisible();
  await page.getByRole("link", { name: "Panel" }).click();
  await expect(view).toBeHidden();
  await expect(page.locator(".hd-panel > .hd-dashboard")).toBeVisible();
});

test("side panels keep their width next to the rail at 1280", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const grid = page.locator(".hd-panel > .hd-dashboard");
  const locked = await grid.boundingBox();
  await page.getByRole("button", { name: "Edit layout" }).click();
  // Entering edit mode keeps the grid's size: the catalog opens on demand (#375).
  expect(await grid.boundingBox()).toEqual(locked);
  await page.getByRole("button", { name: "Add widget" }).click();
  const panel = page.getByRole("complementary", { name: "Add widget" });
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox())?.width).toBeLessThanOrEqual(360);
  // The rail (expanded, 200 px) and the catalog leave the dashboard the rest.
  const rail = await page.getByRole("navigation", { name: "Sections" }).boundingBox();
  const dashboard = await grid.boundingBox();
  expect(dashboard?.width).toBeGreaterThanOrEqual(1280 - (rail?.width ?? 0) - 360 - 1);
});

test("OBS dock: the bottom bar switches sections, and Panel's badge counts what arrived (#439)", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 400, height: 700 });
  await page.goto("/?view=dock");
  const bar = page.getByRole("navigation", { name: "Sections" });
  await expect(bar).toBeVisible();
  // At the bottom of the window, below the status bar.
  const status = await page.getByRole("contentinfo").boundingBox();
  const box = await bar.boundingBox();
  expect(box && status && box.y >= status.y + status.height - 1).toBe(true);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(700, 0);

  await bar.getByRole("link", { name: "Stream" }).click();
  await expect(page).toHaveURL(/\/stream\?view=dock$/);
  await expect(page.getByRole("region", { name: "Stream" })).toBeVisible();
  await emit(request, "streamerbot", "Twitch.Follow.json", { id: uid("nav-follow") });
  await expect(bar.getByRole("link", { name: "Panel, 1 new event" })).toBeVisible();
  // The follow also queued an alert on the shared core: clear it for the specs that test alerts.
  for (const step of ["clear", "skip"])
    expect((await request.post(`/api/alerts/${step}`, { data: {} })).ok()).toBe(true);
  await expect
    .poll(async () => (await (await request.get("/api/alerts")).json()).current ?? null)
    .toBeNull();

  await bar.getByRole("link", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings\?view=dock$/);
  await bar.getByRole("link", { name: "Panel, 1 new event" }).click();
  await expect(page).toHaveURL(/\/\?view=dock$/);
  await expect(bar.getByRole("link", { name: "Panel", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  // No horizontal scroll down to 320 px.
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/settings?view=dock");
  await expect(bar).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
