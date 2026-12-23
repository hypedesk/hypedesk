// SPDX-License-Identifier: AGPL-3.0-only
// E2E smoke flows (#134). Few on purpose: each UI issue adds its main flow, not every detail.

import { gaming } from "@hypedesk/dashboard/presets";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { emit, streamerbotRequests, twitchChat, uid } from "./fake.ts";

const chatLog = (page: Page) => page.getByRole("log", { name: "Unified chat" });
const dashboardRow = (page: Page, text: string) =>
  chatLog(page).locator("article", { hasText: text });
const overlayRow = (page: Page, text: string) => page.locator("#chat > li", { hasText: text });
/** The OBS chat overlay: an instance of the official Chat widget (#312). */
const chatWidget = async (request: APIRequestContext) => {
  const res = await request.post("/api/widgets/chat/instances", { data: { name: uid("Chat") } });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { url: string }).url;
};

test("a chat message reaches the dashboard's unified chat and the OBS overlay", async ({
  page,
  context,
  request,
}) => {
  const overlay = await context.newPage();
  await page.goto("/");
  await overlay.goto(await chatWidget(request));
  const twitch = uid("hello from twitch");
  const tiktok = uid("hello from tiktok");

  await emit(request, "streamerbot", "Twitch.ChatMessage.json", twitchChat(uid("tw"), twitch));
  await emit(request, "tikfinity", "chat.json", { msgId: uid("tt"), comment: tiktok });

  await expect(dashboardRow(page, twitch)).toHaveAttribute("data-platform", "twitch");
  await expect(dashboardRow(page, tiktok)).toHaveAttribute("data-platform", "tiktok");
  await expect(overlayRow(overlay, twitch)).toHaveAttribute("data-platform", "twitch");
  await expect(overlayRow(overlay, tiktok)).toHaveAttribute("data-platform", "tiktok");
});

test("a deletion strikes the message in the dashboard and hides it in the overlay", async ({
  page,
  context,
  request,
}) => {
  const overlay = await context.newPage();
  await page.goto("/");
  await overlay.goto(await chatWidget(request));
  const id = uid("tw");
  const deleted = uid("delete me");
  const banned = uid("ban me");
  const kept = uid("keep me");
  const user = String(Date.now());

  await emit(request, "streamerbot", "Twitch.ChatMessage.json", twitchChat(id, deleted));
  await emit(
    request,
    "streamerbot",
    "Twitch.ChatMessage.json",
    twitchChat(uid("tw"), banned, user),
  );
  await emit(request, "streamerbot", "Twitch.ChatMessage.json", twitchChat(uid("tw"), kept));
  for (const text of [deleted, banned, kept]) await expect(overlayRow(overlay, text)).toBeVisible();

  // Message scope.
  await emit(request, "streamerbot", "Twitch.ChatMessageDeleted.json", { messageId: id });
  // User scope: a ban removes everything that user sent.
  await emit(request, "streamerbot", "Twitch.UserBanned.json", { targetUser: { id: user } });

  for (const text of [deleted, banned]) {
    await expect(dashboardRow(page, text)).toHaveClass(/hd-chat-deleted/);
    await expect(dashboardRow(page, text)).toContainText("(deleted)");
    await expect(overlayRow(overlay, text)).toHaveCount(0);
  }
  await expect(dashboardRow(page, kept)).not.toHaveClass(/hd-chat-deleted/);
  await expect(overlayRow(overlay, kept)).toBeVisible();
});

test("sending a message goes out through the source", async ({ page, request }) => {
  await page.goto("/");
  const text = uid("hi chat");
  const box = page.getByRole("textbox", { name: "Message" });
  // Twitch can send once the source reports its capabilities; TikTok never can (BRIEF §4).
  await expect(page.getByRole("checkbox", { name: "Twitch" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "TikTok" })).toBeDisabled();
  await box.fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();

  await expect(box).toHaveValue("");
  await expect
    .poll(async () => (await streamerbotRequests(request)).find((m) => m.message === text))
    .toMatchObject({ request: "SendMessage", platform: "twitch", message: text });
});

test.describe("edit mode", () => {
  // The core is shared by every spec (and kept between local runs): start from, and leave, the
  // default layout.
  const resetLayout = async ({ request }: { request: APIRequestContext }) => {
    expect((await request.put("/api/layouts/gaming", { data: gaming })).ok()).toBe(true);
    expect((await request.post("/api/layouts/gaming/activate", { data: {} })).ok()).toBe(true);
  };
  test.beforeEach(resetLayout);
  test.afterEach(resetLayout);

  test("add a widget, change a setting, and the layout is saved", async ({ page, request }) => {
    const text = uid("timestamped");
    await emit(request, "streamerbot", "Twitch.ChatMessage.json", twitchChat(uid("tw"), text));
    await page.goto("/");
    await expect(dashboardRow(page, text).locator("time.hd-chat-time")).toBeAttached();
    await page.getByRole("button", { name: "Edit layout" }).click();

    await page.getByRole("button", { name: "Add widget" }).click();
    await page.getByRole("button", { name: "Add Connection status" }).click();
    await expect(page.locator(".hd-tab-title", { hasText: "Connection status" })).toBeVisible();

    await page.getByRole("button", { name: "Actions for Unified chat" }).click();
    await page.locator(".hd-menu").getByRole("button", { name: "Settings" }).click();
    await page.getByRole("checkbox", { name: "Show timestamps" }).uncheck();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "Done" }).click();

    // Saved in the core: a reload comes back with both changes. Writes are debounced, so wait for
    // the settings change too, not only the added widget (it is written first).
    const saved = () =>
      page.request.get("/api/layouts/gaming").then(async (r) => JSON.stringify(await r.json()));
    await expect.poll(saved).toContain("core.connection-status");
    await expect.poll(saved).toContain('"showTimestamps":false');
    await page.reload();
    await expect(page.locator(".hd-tab-title", { hasText: "Connection status" })).toBeVisible();
    await expect(dashboardRow(page, text)).toBeVisible();
    await expect(page.locator("time.hd-chat-time")).toHaveCount(0);
  });

  test("two windows editing: the arrangement and the settings follow, without saving back (#517)", async ({
    page,
    context,
    request,
  }) => {
    // A different size, so its panels measure differently.
    const other = await context.newPage();
    await other.setViewportSize({ width: 1000, height: 600 });
    const writes: string[] = [];
    for (const p of [page, other]) {
      await p.goto("/");
      await p.getByRole("button", { name: "Edit layout" }).click();
      p.on("request", (r) => {
        if (r.method() === "PUT" && r.url().includes("/api/layouts/")) writes.push(r.url());
      });
    }
    // A message half typed in the other window: its panel must not mount again.
    const draft = other.getByRole("textbox", { name: "Message" });
    await draft.fill("half typed");

    await page.getByRole("button", { name: "Add widget" }).click();
    await page.getByRole("button", { name: "Add Stream info" }).click();
    await expect(other.locator(".hd-tab-title", { hasText: "Stream info" })).toBeVisible();
    await expect(draft).toHaveValue("half typed");

    // The new widget follows the core's stream info.
    const title = uid("title");
    await emit(request, "streamerbot", "Twitch.StreamUpdate.json", { status: title });
    await expect(other.locator(".hd-stream-info-now")).toContainText(title);

    // Longer than any debounce: neither window answers the other's save with its own.
    const saves = writes.length;
    await page.waitForTimeout(2000);
    expect(writes).toHaveLength(saves);
    expect(saves).toBeLessThanOrEqual(2);
  });

  test("a widget's OBS URL renders only that widget, transparent, and follows the theme (#262)", async ({
    page,
    context,
    request,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Edit layout" }).click();
    await page.getByRole("button", { name: "Actions for Unified chat" }).click();
    await page.locator(".hd-menu").getByRole("button", { name: "Settings" }).click();
    const url = await page.locator("#hd-widget-obs-url").textContent();
    expect(url).toMatch(/\/\?widget=chat-1&transparent=1$/);

    const obs = await context.newPage();
    // Same port as the dashboard: OBS uses loopback, the test uses the core it already has.
    await obs.goto(`/${new URL(url ?? "").search}`);
    const text = uid("in obs");
    await emit(request, "streamerbot", "Twitch.ChatMessage.json", twitchChat(uid("tw"), text));
    await expect(dashboardRow(obs, text)).toBeVisible();
    // Only the widget: no dashboard chrome, no other panel.
    await expect(obs.locator(".hd-app, .dv-tab, [aria-label='Send message']")).toHaveCount(0);
    // Transparent all the way down: the page and the widget's own container.
    for (const selector of ["body", ".hd-widget-view", ".hd-widget-view > *"])
      expect(
        await obs
          .locator(selector)
          .first()
          .evaluate((el) => getComputedStyle(el).backgroundColor),
      ).toBe("rgba(0, 0, 0, 0)");

    const token = () =>
      obs.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue("--color-text-primary"),
      );
    const before = await token();
    try {
      await request.put("/api/themes/active", { data: { id: "builtin:neutral-light" } });
      await expect.poll(token).not.toBe(before);
    } finally {
      await request.put("/api/themes/active", { data: { id: "builtin:neutral" } });
    }
  });
});
