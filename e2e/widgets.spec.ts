// SPDX-License-Identifier: AGPL-3.0-only
// Overlay widgets end to end (#308, #309, #312): the real widget origin serves an instance page,
// the real runtime bundle connects to its read-only socket, and events, chat and alerts reach the
// widget's listeners in a real browser.
import { gaming } from "@hypedesk/dashboard/presets";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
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

// #414: each official widget places itself from its `box` rect field, so the editor's handles line
// up with it on both canvases and a drag reaches the page live; a plain /w/<id>/ page without the
// field looks as before (the default), and nothing about the URL changes.
const OFFICIAL = [
  { id: "alert-box", name: "Alert Box", label: "Alert box", element: "#alert", full: true },
  { id: "chat", name: "Chat", label: "Chat column", element: "#chat", full: true },
  { id: "info-bar", name: "Info bar", label: "Info bar", element: "#box", full: false },
  { id: "goals", name: "Goals", label: "Goals", element: "#goals", full: true },
];
for (const w of OFFICIAL)
  test(`the official ${w.name} sits in its box: plain page and editor handles (#414)`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    // An instance saved before #414 (no `box`): the widget fills the page as it did.
    const old = await addInstance(request, w.id, uid(`${w.name} old`));
    expect(old.url).toMatch(/\/w\/[0-9a-f]+\/$/);
    await page.goto(old.url);
    const el = page.locator(w.element);
    await expect(el).toHaveCSS("left", "0px");
    await expect(el).toHaveCSS("width", "1280px");
    // The bar keeps its own size at the top-left corner of an 8 % box.
    expect(await el.evaluate((e) => Math.round(e.getBoundingClientRect().height))).toBe(
      w.full ? 720 : 58,
    );
    if (!w.full) expect(await page.locator("#bar").boundingBox()).toMatchObject({ x: 0, y: 0 });

    // A saved box places it, in percent of the page.
    const box = { x: 10, y: 20, width: 50, height: 40 };
    const placed = await addInstance(request, w.id, uid(`${w.name} placed`), { box });
    await page.goto(placed.url);
    await expect(el).toHaveCSS("left", "128px");
    await expect(el).toHaveCSS("top", "144px");
    await expect(el).toHaveCSS("width", "640px");
    await expect(el).toHaveCSS("height", "288px");

    // In the editor the handle box covers the element on 16:9 and 9:16, and a drag moves it live.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Overlay widgets" }).click();
    const instanceName = (await (await request.get("/api/widgets")).json())
      .find((x: { id: string }) => x.id === w.id)
      .instances.find((i: { id: string }) => placed.url.includes(i.id)).name as string;
    await page.getByRole("button", { name: `Edit ${instanceName}` }).click();
    const editor = page.getByRole("dialog", { name: w.name });
    const inner = editor.frameLocator("iframe").locator(w.element);
    const handle = editor.getByRole("button", { name: w.label, exact: true });
    const aligned = () =>
      expect
        .poll(async () => {
          const [a, b] = [await handle.boundingBox(), await inner.boundingBox()];
          return (["x", "y", "width", "height"] as const).every(
            (k) => Math.abs((a?.[k] ?? 0) - (b?.[k] ?? -9)) < 1.5,
          );
        })
        .toBe(true);
    await aligned();
    const start = await handle.boundingBox();
    const canvas = await editor.locator(".hd-preview-canvas").boundingBox();
    if (!start || !canvas) throw new Error("no box");
    await page.mouse.move(start.x + 20, start.y + 20);
    await page.mouse.down();
    await page.mouse.move(start.x + 20 + canvas.width / 10, start.y + 20, { steps: 4 });
    await page.mouse.up();
    await expect(editor.getByRole("group", { name: w.label }).getByLabel("X (%)")).not.toHaveValue(
      "10",
    );
    await aligned();
    await editor.getByRole("button", { name: "9:16" }).click();
    await aligned();
    await editor.getByRole("button", { name: "Discard changes" }).click();
    await aligned();
  });

// #433: the layout edit flow in a real browser — the keyboard Move menu (#381), undo/redo (#374),
// Discard and Done from the edit bar (#375), and the arrangement saved in the core.
test("edit mode: move from the keyboard, undo, redo, discard, done, reload (#433)", async ({
  page,
  request,
}) => {
  // The core is shared by every spec: start from, and leave, the default layout.
  const reset = async () => {
    expect((await request.put("/api/layouts/gaming", { data: gaming })).ok()).toBe(true);
    expect((await request.post("/api/layouts/gaming/activate", { data: {} })).ok()).toBe(true);
  };
  await reset();
  try {
    await page.goto("/");
    const bar = page.getByRole("group", { name: "Layout editing" });
    /** The tab titles of the group that holds the Unified chat. */
    const chatGroup = (p: Page) =>
      p
        .locator(".dv-groupview")
        .filter({ has: p.locator(".hd-tab-title", { hasText: "Unified chat" }) })
        .locator(".hd-tab-title");
    const moved = ["Unified chat", "Send message"];
    const saved = () =>
      request.get("/api/layouts/gaming").then(async (r) => JSON.stringify(await r.json()));
    const move = async () => {
      await page.getByRole("button", { name: "Actions for Send message" }).click();
      await page.locator(".hd-menu").getByRole("button", { name: "Unified chat" }).click();
      await expect(chatGroup(page)).toHaveText(moved);
    };

    await page.getByRole("button", { name: "Edit layout" }).click();
    await expect(bar).toBeVisible();
    await move();
    await bar.getByRole("button", { name: "Undo" }).click();
    await expect(chatGroup(page)).toHaveText(["Unified chat"]);
    await page.keyboard.press("ControlOrMeta+Shift+Z");
    await expect(chatGroup(page)).toHaveText(moved);

    await bar.getByRole("button", { name: "Discard" }).click();
    await expect(bar).toBeHidden();
    await expect(chatGroup(page)).toHaveText(["Unified chat"]);
    await expect.poll(saved).toBe(JSON.stringify(gaming));

    await page.getByRole("button", { name: "Edit layout" }).click();
    await move();
    await bar.getByRole("button", { name: "Done" }).click();
    await expect(bar).toBeHidden();
    await expect.poll(saved).toContain('"tabs":["chat-1","send-1"]');
    await page.reload();
    await expect(chatGroup(page)).toHaveText(moved);
  } finally {
    await reset();
  }
});
