// SPDX-License-Identifier: AGPL-3.0-only
// Overlay widgets end to end (#308, #309, #312): the real widget origin serves an instance page,
// the real runtime bundle connects to its read-only socket, and events, chat and alerts reach the
// widget's listeners in a real browser.
import { type APIRequestContext, expect, test } from "@playwright/test";
import { emit, twitchChat, uid } from "./fake.ts";

const b64 = (s: string) => Buffer.from(s).toString("base64");

/** A tiny widget that logs every runtime event into the page, installed through the REST API. */
async function installProbe(request: APIRequestContext) {
  const files = {
    "widget.json": JSON.stringify({
      id: "e2e-probe",
      name: "E2E probe",
      author: "HypeDesk",
      version: "1.0.0",
      license: "MIT",
    }),
    "fields.json": JSON.stringify({
      title: { type: "text", label: "Title", value: "probe" },
      widgetDuration: { type: "number", label: "Duration", value: 30 },
    }),
    "widget.html": `<h1 id="title">{{title}}</h1><ol id="log"></ol>`,
    "widget.css": "body { background: transparent; }",
    "widget.js": `
      const log = (s) => {
        const li = document.createElement("li");
        li.textContent = s;
        document.getElementById("log").append(li);
      };
      window.addEventListener("onWidgetLoad", (e) =>
        log("load " + e.detail.instance.name + " " + e.detail.fieldData.title));
      window.addEventListener("onEventReceived", (e) => {
        const { listener, event } = e.detail;
        if (listener === "message") log("message " + event.data.text);
        if (listener === "hypedesk:alert") {
          log("alert " + event.event.type);
          HypeDesk.resumeQueue();
        }
      });
    `,
  };
  const res = await request.post("/api/widgets", {
    data: {
      files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, b64(v)])),
      replace: true,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const widget = await res.json();
  return widget.instances[0] as { id: string; name: string; url: string };
}

test("a widget instance page loads the runtime and receives chat and alerts", async ({
  page,
  request,
}) => {
  const instance = await installProbe(request);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(instance.url);
  const log = page.locator("#log > li");

  await expect(page.locator("#title")).toHaveText("probe");
  await expect(log.first()).toHaveText(`load ${instance.name} probe`);

  const text = uid("widget chat");
  await emit(request, "streamerbot", "Twitch.ChatMessage.json", twitchChat(uid("tw"), text));
  await expect(log.filter({ hasText: `message ${text}` })).toHaveCount(1);

  const test = await request.post("/api/alerts/test", {
    data: { type: "follow", platform: "twitch" },
  });
  expect(test.status()).toBe(204);
  await expect(log.filter({ hasText: "alert follow" })).toHaveCount(1);
  // The probe resumes at once, so the queue empties without waiting for widgetDuration.
  await expect
    .poll(async () => (await (await request.get("/api/alerts")).json()).current ?? null)
    .toBeNull();
  expect(errors).toEqual([]);
});

/** A new instance of an official widget (#312), as the dashboard adds one. */
async function addInstance(request: APIRequestContext, widgetId: string, name: string, data = {}) {
  const res = await request.post(`/api/widgets/${widgetId}/instances`, { data: { name, data } });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()) as { id: string; url: string };
}

test("the official Alert Box shows a test alert on two instances and releases the queue", async ({
  page,
  context,
  request,
}) => {
  const h = await addInstance(request, "alert-box", uid("Alerts – horizontal"), {
    alert1_duration: 1,
  });
  const v = await addInstance(request, "alert-box", uid("Alerts – vertical"), {
    alert1_duration: 2,
    alert1_line1: "{user} follows (vertical)",
  });
  const vertical = await context.newPage();
  await page.goto(`${h.url}?lang=es`);
  await vertical.goto(v.url);
  // Both pages must be connected before the alert goes out.
  for (const p of [page, vertical])
    await expect.poll(() => p.evaluate(() => HypeDesk.getOverlayStatus().connected)).toBe(true);

  await request.post("/api/alerts/test", { data: { type: "follow", platform: "twitch" } });
  await expect(page.locator(".alert .line")).toHaveText(["¡HypeDesk te sigue!", "Test alert"]);
  await expect(page.locator(".alert img.media")).toHaveAttribute("src", "assets/star.png");
  await expect(vertical.locator(".alert .line").first()).toHaveText("HypeDesk follows (vertical)");
  // The star is served from the widget folder.
  expect(
    (await request.get(new URL("assets/star.png", h.url).href)).headers()["content-type"],
  ).toBe("image/png");
  // The queue waits for the slowest instance, then empties.
  await expect(page.locator(".alert")).toHaveCount(0);
  await expect
    .poll(async () => (await (await request.get("/api/alerts")).json()).current ?? null, {
      timeout: 10_000,
    })
    .toBeNull();
  await expect(vertical.locator(".alert")).toHaveCount(0);
});

test("the official Chat shows messages, and /overlay/chat now leads to it", async ({
  page,
  request,
}) => {
  const chat = await addInstance(request, "chat", uid("Chat"));
  const before = uid("said before the page opened");
  await emit(request, "streamerbot", "Twitch.ChatMessage.json", twitchChat(uid("tw"), before));
  await page.goto("/overlay/chat");
  await expect(page).toHaveURL(/\/w\/[0-9a-f]+\/$/);
  // The replayed chat fills the page on load.
  await expect(page.locator("#chat > li", { hasText: before })).toBeVisible();
  const live = uid("said live");
  await emit(request, "tikfinity", "chat.json", { msgId: uid("tt"), comment: live });
  await expect(page.locator("#chat > li", { hasText: live })).toHaveAttribute(
    "data-platform",
    "tiktok",
  );
  expect(chat.url).toContain("/w/");
});

test("the official Info bar shows LIVE in the page language", async ({ page, request }) => {
  const bar = await addInstance(request, "info-bar", uid("Info bar"), { name: "Streamer" });
  await page.goto(`${bar.url}?lang=es`);
  await expect(page.getByText("EN VIVO")).toBeVisible();
  await expect(page.getByText("Streamer", { exact: true })).toBeVisible();
});
