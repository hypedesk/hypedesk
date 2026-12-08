// SPDX-License-Identifier: AGPL-3.0-only
// In-app update (#227, #274): the dashboard's Install goes through the core's real write guard to
// the updater, which downloads from the harness's fake GitHub, verifies the signature and launches.
import { expect, test } from "@playwright/test";
import { FAKE } from "./fake.ts";

test("Install downloads, verifies and launches the installer; a bad signature shows the error", async ({
  page,
  request,
}) => {
  const signature = (good: boolean) => request.put(`${FAKE}/update/signature`, { data: { good } });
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
      args: ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"],
    },
  ]);
});
