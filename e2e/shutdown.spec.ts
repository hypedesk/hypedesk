// SPDX-License-Identifier: AGPL-3.0-only
// Shut down server (#244): from the dashboard and from the OBS dock, through the core's real
// CSRF checks. The harness counts the shutdown instead of stopping the shared core.
import { expect, test } from "@playwright/test";
import { FAKE } from "./fake.ts";

for (const path of ["/", "/?view=dock"]) {
  test(`Settings → Shut down server asks first, then stops the core (${path})`, async ({
    page,
    request,
  }) => {
    const count = async () => (await (await request.get(`${FAKE}/shutdowns`)).json()) as number;
    const before = await count();
    await page.goto(path);
    // The rail on desktop; the top bar's gear in the dock until its bottom bar (#439).
    await page
      .getByRole(path === "/" ? "link" : "button", { name: "Settings", exact: true })
      .click();
    await page.getByRole("link", { name: "Server", exact: true }).click();
    await page.getByRole("button", { name: "Shut down server" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    expect(await count()).toBe(before);

    await page.getByRole("button", { name: "Shut down server" }).click();
    await page.getByRole("button", { name: "Shut down", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "server is stopped" })).toBeVisible();
    await expect.poll(count).toBe(before + 1);
  });
}

test("the core refuses a shutdown without the X-HypeDesk header", async ({ request }) => {
  const res = await request.post("/api/shutdown", { data: {} });
  expect(res.status()).toBe(403);
  expect((await request.get("/api/health")).ok()).toBe(true);
});
