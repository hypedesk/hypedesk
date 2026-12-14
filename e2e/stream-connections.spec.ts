// SPDX-License-Identifier: AGPL-3.0-only
// Stream and Connections sections (BRIEF §6 v26, #441): each page opens from the rail, and an old
// Settings link lands on its new place.
import { expect, test } from "@playwright/test";

test("the rail opens Stream info and every Connections page; old Settings links redirect", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const rail = page.getByRole("navigation", { name: "Sections" });
  const h1 = page.getByRole("heading", { level: 1 });

  await rail.getByRole("link", { name: "Stream" }).click();
  await expect(page).toHaveURL(/\/stream$/);
  await expect(h1).toHaveText("Stream info");

  await rail.getByRole("link", { name: "Connections" }).click();
  await expect(h1).toHaveText("Sources");
  const section = page.getByRole("region", { name: "Connections" });
  const menu = section.getByRole("navigation", { name: "Connections" });
  await menu.getByRole("link", { name: "Streamer.bot action pack" }).click();
  await expect(page).toHaveURL(/\/connections\/bridge-pack$/);
  await expect(h1).toHaveText("Streamer.bot action pack");
  await menu.getByRole("link", { name: "OBS" }).click();
  await expect(page).toHaveURL(/\/connections\/obs$/);
  await expect(section.getByRole("button", { name: "Copy dock URL" })).toBeVisible();
  // Nothing inside sticks out sideways: long URLs wrap.
  expect(await section.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  await page.goto("/settings/browserSources");
  await expect(page).toHaveURL(/\/connections\/obs$/);
  await expect(h1).toHaveText("OBS");
});
