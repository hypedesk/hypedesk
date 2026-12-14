// SPDX-License-Identifier: AGPL-3.0-only
// Goals end to end (#445): deleting a goal from the dashboard's Goals widget goes through the core's
// CSRF guard, removes it from the database, and the Goals overlay widget drops it live.
import { gaming } from "@hypedesk/dashboard/presets";
import { expect, test } from "@playwright/test";
import { uid } from "./fake.ts";

test("deleting a goal removes it from the dashboard, the core and the overlay", async ({
  page,
  context,
  request,
}) => {
  const title = uid("Goal to delete");
  const created = await request.post("/api/goals", {
    data: { title, metric: "follows", platforms: [], target: 50 },
  });
  expect(created.status(), await created.text()).toBe(201);
  const overlay = await request.post("/api/widgets/goals/instances", {
    data: { name: uid("Goals overlay"), data: {} },
  });
  expect(overlay.status(), await overlay.text()).toBe(201);
  const obs = await context.newPage();
  await obs.goto(((await overlay.json()) as { url: string }).url);
  await expect(obs.getByText(title)).toBeVisible();

  // A layout with the Goals widget; the shared core goes back to the default one afterwards.
  const layout = {
    ...gaming,
    widgets: { "goals-1": { widget: "core.goals", settings: {} } },
    contexts: { desktop: { root: { tabs: ["goals-1"] } }, dock: { root: { tabs: ["goals-1"] } } },
  };
  expect((await request.put("/api/layouts/gaming", { data: layout })).ok()).toBe(true);
  expect((await request.post("/api/layouts/gaming/activate", { data: {} })).ok()).toBe(true);
  try {
    await page.goto("/");
    const goal = page.getByRole("listitem", { name: title });
    await expect(goal).toBeVisible();
    page.once("dialog", (d) => void d.accept());
    await goal.getByRole("button", { name: `Actions for ${title}` }).click();
    await goal.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(goal).toHaveCount(0);
    expect(await page.locator(".hd-action-error").count()).toBe(0);
    const left = (await (await request.get("/api/goals")).json()) as { title: string }[];
    expect(left.map((g) => g.title)).not.toContain(title);
    await expect(obs.getByText(title)).toHaveCount(0);
  } finally {
    expect((await request.put("/api/layouts/gaming", { data: gaming })).ok()).toBe(true);
    expect((await request.post("/api/layouts/gaming/activate", { data: {} })).ok()).toBe(true);
  }
});
