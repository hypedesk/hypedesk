// SPDX-License-Identifier: AGPL-3.0-only
// In-app update (#227, #274): the dashboard's Install goes through the core's real write guard to
// the updater, which downloads from the harness's fake GitHub, verifies the signature and launches.
import { type APIRequestContext, expect, test } from "@playwright/test";
import { FAKE } from "./fake.ts";

const release = (request: APIRequestContext, available: boolean) =>
  request.put(`${FAKE}/update/release`, { data: { available } });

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
