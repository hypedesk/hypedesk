// SPDX-License-Identifier: AGPL-3.0-only
// E2E smoke flows (#134). Few on purpose: each UI issue adds its main flow, not every detail.

import { gaming } from "@hypedesk/dashboard/presets";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { emit, streamerbotRequests, twitchChat, uid } from "./fake.ts";

const chatLog = (page: Page) => page.getByRole("log", { name: "Unified chat" });
const dashboardRow = (page: Page, text: string) =>
  chatLog(page).locator("article", { hasText: text });
const overlayRow = (page: Page, text: string) => page.locator("#chat > li", { hasText: text });

test("a chat message reaches the dashboard's unified chat and the OBS overlay", async ({
  page,
  context,
  request,
}) => {
  const overlay = await context.newPage();
  await page.goto("/");
  await overlay.goto("/overlay/chat");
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
  await overlay.goto("/overlay/chat");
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

    await page.getByRole("button", { name: "Add Connection status" }).click();
    await expect(page.locator(".hd-tab-title", { hasText: "Connection status" })).toBeVisible();

    await page.getByRole("button", { name: "Unified chat settings" }).click();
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
});
