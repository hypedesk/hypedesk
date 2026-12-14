// SPDX-License-Identifier: AGPL-3.0-only
// In-app update (#227, #274): the dashboard's Install goes through the core's real write guard to
// the updater, which downloads from the harness's fake GitHub, verifies the signature and launches.
import { type APIRequestContext, expect, test } from "@playwright/test";
import { FAKE } from "./fake.ts";

const release = (request: APIRequestContext, available: boolean, check = true) =>
  request.put(`${FAKE}/update/release`, { data: { available, check } });

// The harness starts without a release, and every update spec puts that back: other specs never
// see the banner, and this file can run again against the same core.
test.afterEach(({ request }) => release(request, false));

test("without a newer release the dashboard offers no update", async ({ page, request }) => {
  expect(await (await request.get("/api/update")).json()).toMatchObject({ status: "none" });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Edit layout" })).toBeVisible();
  await expect(page.getByText(/Version .* available/)).toHaveCount(0);
});

test("Install downloads, verifies and launches the installer; a bad signature shows the error", async ({
  page,
  request,
}) => {
  const signature = (good: boolean) => request.put(`${FAKE}/update/signature`, { data: { good } });
  await release(request, true);
  await signature(false);
  await page.goto("/");
  await page.getByRole("button", { name: "Install", exact: true }).click();
  const dialog = page.getByRole("dialog");

  await dialog.getByRole("button", { name: "Install now" }).click();
  await expect(dialog.getByRole("alert")).toContainText("signature does not match", {
    timeout: 15_000,
  });
  expect(await (await request.get(`${FAKE}/update/launches`)).json()).toEqual([]);

  await signature(true);
  await dialog.getByRole("button", { name: "Try again" }).click();
  const current = dialog.locator('li[aria-current="step"]');
  await expect(current).toContainText("1. Download");
  await expect
    .poll(() => dialog.locator("progress").evaluate((p: HTMLProgressElement) => p.value))
    .toBeGreaterThan(0);
  await expect(current).toContainText("3. Install", { timeout: 15_000 });
  await expect(dialog.locator('li[data-done="true"]')).toHaveText([
    "✓ 1. Download",
    "✓ 2. Verify signature",
  ]);
  expect(await (await request.get(`${FAKE}/update/launches`)).json()).toEqual([
    {
      file: expect.stringMatching(/HypeDesk-Setup-0\.2\.0\.exe$/),
      args: ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/RESTARTCORE"],
    },
  ]);
});

test("Settings → About / Updates: the version, Check for updates, then Install from there (#452)", async ({
  page,
  request,
}) => {
  await release(request, true, false);
  await page.goto("/settings/about");
  const about = page.getByRole("region", { name: "Settings" });
  await expect(about.getByText("Not checked yet")).toBeVisible();
  await about.getByRole("button", { name: "Check for updates" }).click();
  await expect(about.getByText(/Version 0\.2\.0 available/)).toBeVisible();
  await expect(about.getByText(/^Last checked: /)).toBeVisible();
  await expect(page.getByRole("link", { name: "Settings, update available" })).toBeVisible();
  await about.getByRole("button", { name: "Install", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Install now" })).toBeVisible();
});

for (const [view, width] of [
  ["dock", 400],
  ["mobile", 390],
] as const)
  test(`${view}: no banner; a dot on Settings leads to the Updates page (#452)`, async ({
    page,
    request,
  }) => {
    await release(request, true);
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/?view=${view}`);
    const settings = page.getByRole("link", { name: "Settings, update available" });
    await expect(settings).toBeVisible();
    await expect(page.getByRole("region", { name: "HypeDesk update" })).toHaveCount(0);
    await settings.click();
    await expect(page).toHaveURL(`/settings/about?view=${view}`);
    await expect(page.getByRole("button", { name: "Install", exact: true })).toBeVisible();
  });

// The core and the dashboard start together, so the page reads the state before the core's first
// check has answered (#455): the update still shows within seconds, without a reload.
for (const [view, width] of [
  ["desktop", 1280],
  ["dock", 400],
  ["mobile", 390],
] as const)
  test(`${view}: an update the core finds after the page loaded shows within seconds (#455)`, async ({
    page,
    request,
  }) => {
    await release(request, true, false);
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/?view=${view}`);
    await expect(page.getByRole("link", { name: "Settings", exact: true })).toBeVisible();
    await release(request, true);
    const shown =
      view === "desktop"
        ? page.getByRole("region", { name: "HypeDesk update" })
        : page.getByRole("link", { name: "Settings, update available" });
    await expect(shown).toBeVisible({ timeout: 10_000 });
  });
