// SPDX-License-Identifier: AGPL-3.0-only
// Overlay widgets end to end (#308, #309, #313): the real widget origin serves an installed widget,
// the real runtime runs in the browser, and the core's alert queue reaches every instance.
import { type APIRequestContext, expect, test } from "@playwright/test";
import { FAKE, uid } from "./fake.ts";

const b64 = (s: string) => Buffer.from(s).toString("base64");

/** A tiny widget that prints what the runtime dispatches and resumes the queue. */
const widget = (id: string) => ({
  "widget.json": JSON.stringify({
    id,
    name: "E2E widget",
    author: "HypeDesk",
    version: "1.0.0",
    license: "MIT",
  }),
  "widget.html":
    '<h1 id="title">{{title}}</h1><p id="load"></p><p id="alert"></p><p id="live"></p><div id="box" data-anchor="{{box.anchor}}"></div>',
  "widget.css":
    "#title{color:{{color}}}#box{position:fixed;left:{{box.x}}%;top:{{box.y}}%;width:{{box.width}}%;height:{{box.height}}%}",
  "widget.js": `
const $ = (id) => document.getElementById(id);
window.addEventListener("onWidgetLoad", (e) => {
  $("load").textContent = "loaded " + e.detail.instance.name + " " + e.detail.fieldData.title;
});
window.addEventListener("onEventReceived", (e) => {
  const { listener, event } = e.detail;
  if (listener === "hypedesk:alert") {
    $("alert").textContent = "alert " + event.event.type + " " + (event.event.amount ?? "");
    setTimeout(() => HypeDesk.resumeQueue(), 200);
  }
  if (listener === "hypedesk:settings") $("live").textContent = "live " + event.fieldData.title;
});
`,
  "fields.json": JSON.stringify({
    title: { type: "text", label: "Title", value: "Hello" },
    color: { type: "colorpicker", label: "Color", value: "#ff0000" },
    widgetDuration: { type: "number", label: "Duration", value: 10 },
    box: {
      type: "rect",
      label: "Box",
      value: { x: 10, y: 10, width: 20, height: 20, anchor: "center" },
      group: "Layout",
    },
    // One Alert Box variation (#312's names), so the dashboard offers its "Test".
    alert1_type: {
      type: "dropdown",
      label: "Type",
      value: "tiktokGift",
      options: { follow: "Follow", tiktokGift: "Gift" },
      group: "Alert 1",
    },
    alert1_minAmount: { type: "number", label: "Min", value: 100, group: "Alert 1" },
  }),
});

async function install(request: APIRequestContext, id: string) {
  const files = Object.fromEntries(Object.entries(widget(id)).map(([k, v]) => [k, b64(v)]));
  const res = await request.post("/api/widgets", { data: { files } });
  expect(res.status()).toBe(201);
  return (await res.json()) as { instances: { id: string; url: string }[] };
}

test("an installed widget runs the runtime on the widget origin and gets alerts and settings live", async ({
  context,
  request,
}) => {
  const id = uid("e2e").toLowerCase();
  const installed = await install(request, id);
  const first = installed.instances[0];
  if (!first) throw new Error("no first instance");
  const res = await request.post(`/api/widgets/${id}/instances`, {
    data: { name: "Vertical" },
  });
  expect(res.status()).toBe(201);
  const second = (await res.json()) as { id: string; url: string };

  const errors: string[] = [];
  const pages = await Promise.all([context.newPage(), context.newPage()]);
  for (const p of pages) p.on("pageerror", (e) => errors.push(e.message));
  await pages[0]?.goto(first.url);
  await pages[1]?.goto(second.url);
  const [h, v] = pages as [(typeof pages)[0], (typeof pages)[0]];

  await expect(h.locator("#load")).toHaveText("loaded E2E widget Hello");
  await expect(v.locator("#load")).toHaveText("loaded Vertical Hello");
  await expect(h.locator("#title")).toHaveCSS("color", "rgb(255, 0, 0)");

  // Both instances show the same alert from the core queue.
  const test = await request.post("/api/alerts/test", {
    data: { type: "tiktokGift", platform: "tiktok", amount: 100 },
  });
  expect(test.status()).toBe(204);
  await expect(h.locator("#alert")).toHaveText("alert tiktokGift 100");
  await expect(v.locator("#alert")).toHaveText("alert tiktokGift 100");
  // Both resumed: the queue moves on long before widgetDuration (10 s).
  await expect
    .poll(async () => (await (await request.get("/api/alerts")).json()).current ?? null, {
      timeout: 5000,
    })
    .toBeNull();

  // Instance settings reach only that instance, live.
  const put = await request.put(`/api/widgets/instances/${second.id}`, {
    data: { data: { title: "Changed" } },
  });
  expect(put.ok()).toBe(true);
  await expect(v.locator("#live")).toHaveText("live Changed");
  await expect(h.locator("#live")).toHaveText("");

  expect(errors).toEqual([]);
  await request.delete(`/api/widgets/${id}`);
});

test("Alerts & overlays: an instance URL, the editor's preview-only Test, Test live and settings live", async ({
  page,
  context,
  request,
}) => {
  const id = uid("e2e").toLowerCase();
  const { instances } = await install(request, id);
  const instance = instances[0];
  if (!instance) throw new Error("no first instance");
  const overlay = await context.newPage();
  await overlay.goto(instance.url);
  await expect(overlay.locator("#load")).toHaveText("loaded E2E widget Hello");

  await page.goto("/");
  await page.getByRole("link", { name: "Alerts & overlays" }).click();
  await page.getByRole("link", { name: "Overlay widgets" }).click();
  const card = page.getByRole("article", { name: "E2E widget" }).last();
  await expect(card.getByText(instance.url)).toBeVisible();

  // The full-screen editor (#409): form left, a preview session of the instance right (#410).
  await card.getByRole("button", { name: "Edit E2E widget" }).click();
  const editor = page.getByRole("dialog", { name: "E2E widget" });
  const frame = editor.getByTitle("Preview of E2E widget");
  await expect(frame).toHaveAttribute("src", /\?preview=[\w-]+$/);
  const src = new URL((await frame.getAttribute("src")) ?? "");
  expect(`${src.origin}${src.pathname}`).toBe(instance.url);
  const preview = editor.frameLocator("iframe");
  await expect(preview.locator("#load")).toHaveText("loaded E2E widget Hello");

  // "Test" reaches the preview only: the overlay and the queue never see it.
  await editor.getByRole("button", { name: "Test", exact: true }).click();
  await expect(preview.locator("#alert")).toHaveText("alert tiktokGift 100");
  expect((await (await request.get("/api/alerts")).json()).current ?? null).toBeNull();
  await page.waitForTimeout(500);
  await expect(overlay.locator("#alert")).toHaveText("");
  // "Test live" goes through the queue: the overlay shows it, the preview does not get it.
  await preview.locator("#alert").evaluate((el) => {
    el.textContent = "";
  });
  await editor.getByRole("button", { name: "Test live" }).click();
  await expect(overlay.locator("#alert")).toHaveText("alert tiktokGift 100");
  await expect(preview.locator("#alert")).toHaveText("");

  const box = await editor.locator(".hd-preview-canvas").boundingBox();
  expect(Math.round(((box?.width ?? 0) / (box?.height ?? 1)) * 100)).toBe(178);
  await editor.getByRole("button", { name: "9:16" }).click();
  await expect(editor.getByRole("button", { name: "9:16" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const tall = await editor.locator(".hd-preview-canvas").boundingBox();
  expect(Math.round(((tall?.width ?? 0) / (tall?.height ?? 1)) * 100)).toBe(56);
  const listed = (await (await request.get("/api/widgets")).json()) as {
    id: string;
    instances: { canvas: string; url: string }[];
  }[];
  expect(listed.find((w) => w.id === id)?.instances[0]).toMatchObject({
    canvas: "vertical",
    url: instance.url,
  });

  await editor.getByLabel("Title").fill("From the dashboard");
  await editor.getByRole("button", { name: "Save settings" }).click();
  await expect(overlay.locator("#live")).toHaveText("live From the dashboard");
  // Saved: nothing left to ask about on the way out.
  await expect(editor.getByText("Unsaved changes")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await expect(card.getByRole("button", { name: "Edit E2E widget" })).toBeFocused();

  // Outside the editor, the picker offers only "Test live", through the queue.
  await expect
    .poll(async () => (await (await request.get("/api/alerts")).json()).current ?? null)
    .toBeNull();
  await overlay.locator("#alert").evaluate((el) => {
    el.textContent = "";
  });
  await card.getByLabel("Alert to test").selectOption({ label: "TikTok gift (TikTok) · 100+" });
  await expect(card.getByRole("button", { name: "Test", exact: true })).toHaveCount(0);
  await card.getByRole("button", { name: "Test live" }).click();
  await expect(overlay.locator("#alert")).toHaveText("alert tiktokGift 100");
  await request.delete(`/api/widgets/${id}`);
});

test("editor drafts reach only the preview until Save; Discard and leaving restore (#411)", async ({
  page,
  context,
  request,
}) => {
  const id = uid("e2e").toLowerCase();
  const { instances } = await install(request, id);
  const instance = instances[0];
  if (!instance) throw new Error("no first instance");
  const overlay = await context.newPage();
  await overlay.goto(instance.url);
  await expect(overlay.locator("#load")).toHaveText("loaded E2E widget Hello");

  await page.goto("/");
  await page.getByRole("link", { name: "Alerts & overlays" }).click();
  await page.getByRole("link", { name: "Overlay widgets" }).click();
  const card = page.getByRole("article", { name: "E2E widget" }).last();
  await card.getByRole("button", { name: "Edit E2E widget" }).click();
  const editor = page.getByRole("dialog", { name: "E2E widget" });
  const preview = editor.frameLocator("iframe");
  await expect(preview.locator("#load")).toHaveText("loaded E2E widget Hello");

  // A field no placeholder uses: a settings frame to the preview only.
  await editor.getByLabel("Duration").fill("3");
  await expect(preview.locator("#live")).toHaveText("live Hello");
  // {{title}} and {{color}}: the preview page is rendered again with the draft.
  await editor.getByLabel("Title").fill("Draft title");
  await editor.getByLabel("Color", { exact: true }).fill("#00ff00");
  await expect(preview.locator("#title")).toHaveText("Draft title");
  await expect(preview.locator("#title")).toHaveCSS("color", "rgb(0, 255, 0)");
  await expect(editor.getByText("Unsaved changes")).toBeVisible();
  // Saved data and the live overlay are unchanged.
  await page.waitForTimeout(300);
  await expect(overlay.locator("#title")).toHaveText("Hello");
  await expect(overlay.locator("#live")).toHaveText("");
  const saved = async () =>
    (
      (await (await request.get("/api/widgets")).json()) as {
        id: string;
        instances: { data: object }[];
      }[]
    ).find((w) => w.id === id)?.instances[0]?.data;
  expect(await saved()).toEqual({});

  // Discard: the saved values in the form and the preview.
  await editor.getByRole("button", { name: "Discard changes" }).click();
  await expect(editor.getByLabel("Title")).toHaveValue("Hello");
  await expect(preview.locator("#title")).toHaveText("Hello");
  await expect(preview.locator("#title")).toHaveCSS("color", "rgb(255, 0, 0)");
  await expect(editor.getByText("Unsaved changes")).toBeHidden();

  // Leaving with unsaved changes asks; dismissing keeps the editor and the draft.
  await editor.getByLabel("Title").fill("Not saved");
  await expect(preview.locator("#title")).toHaveText("Not saved");
  const questions: string[] = [];
  page.once("dialog", (d) => {
    questions.push(d.message());
    void d.dismiss();
  });
  await page.keyboard.press("Escape");
  await expect(editor).toBeVisible();
  page.once("dialog", (d) => {
    questions.push(d.message());
    void d.accept();
  });
  await editor.getByRole("button", { name: "Back" }).click();
  await expect(editor).toBeHidden();
  expect(questions).toEqual([
    "You have unsaved changes. Leave without saving?",
    "You have unsaved changes. Leave without saving?",
  ]);
  expect(await saved()).toEqual({});
  await expect(overlay.locator("#title")).toHaveText("Hello");
  await request.delete(`/api/widgets/${id}`);
});

test("a rect field: the form's numbers and anchor are clamped on save and fill {{box.x}}", async ({
  page,
  context,
  request,
}) => {
  const id = uid("e2e").toLowerCase();
  const { instances } = await install(request, id);
  const instance = instances[0];
  if (!instance) throw new Error("no first instance");

  await page.goto("/");
  await page.getByRole("link", { name: "Alerts & overlays" }).click();
  await page.getByRole("link", { name: "Overlay widgets" }).click();
  const card = page.getByRole("article", { name: "E2E widget" }).last();
  await card.getByRole("button", { name: "Edit E2E widget" }).click();
  const editor = page.getByRole("dialog", { name: "E2E widget" });
  await editor.getByText("Layout").click();
  const box = editor.getByRole("group", { name: "Box" });
  await box.getByLabel("Width (%)").fill("50");
  await box.getByLabel("X (%)").fill("90");
  await box.getByLabel("Anchor").selectOption({ label: "Bottom right" });
  await editor.getByRole("button", { name: "Save settings" }).click();
  await expect(box.getByLabel("X (%)")).toHaveValue("50");

  const saved = await (await request.get("/api/widgets")).json();
  const data = saved
    .find((w: { id: string }) => w.id === id)
    .instances.find((i: { id: string }) => i.id === instance.id).data;
  expect(data.box).toEqual({ x: 50, y: 10, width: 50, height: 20, anchor: "bottom-right" });

  const overlay = await context.newPage();
  await overlay.setViewportSize({ width: 1000, height: 500 });
  await overlay.goto(instance.url);
  const el = overlay.locator("#box");
  await expect(el).toHaveAttribute("data-anchor", "bottom-right");
  await expect(el).toHaveCSS("left", "500px");
  await expect(el).toHaveCSS("width", "500px");
  await expect(el).toHaveCSS("top", "50px");
  await request.delete(`/api/widgets/${id}`);
});

test("rect handles over the preview: drag, resize and arrows are a draft the real page follows; Discard reverts (#413)", async ({
  page,
  request,
}) => {
  const id = uid("e2e").toLowerCase();
  const { instances } = await install(request, id);
  const instance = instances[0];
  if (!instance) throw new Error("no first instance");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("link", { name: "Alerts & overlays" }).click();
  await page.getByRole("link", { name: "Overlay widgets" }).click();
  const card = page.getByRole("article", { name: "E2E widget" }).last();
  await card.getByRole("button", { name: "Edit E2E widget" }).click();
  const editor = page.getByRole("dialog", { name: "E2E widget" });
  const inner = editor.frameLocator("iframe").locator("#box");
  await expect(inner).toHaveCSS("left", "192px");
  const handle = editor.getByRole("button", { name: "Box" });
  const canvas = await editor.locator(".hd-preview-canvas").boundingBox();
  if (!canvas) throw new Error("no canvas");
  // The box sits over the widget's own element, through the canvas scale (once the draft is in).
  const aligned = () =>
    expect
      .poll(async () => {
        const [a, b] = [await handle.boundingBox(), await inner.boundingBox()];
        return (["x", "y", "width", "height"] as const).every(
          (k) => Math.abs((a?.[k] ?? 0) - (b?.[k] ?? -9)) < 1.5,
        );
      })
      .toBe(true);
  /** A percent input, to the pointer's precision. */
  const near = (input: ReturnType<typeof editor.getByLabel>, n: number) =>
    expect.poll(async () => Math.abs(Number(await input.inputValue()) - n)).toBeLessThan(0.3);
  await aligned();

  // Drag by 10 % × 10 % of the frame → x 20, y 20; the real page reloads with the draft.
  const start = await handle.boundingBox();
  if (!start) throw new Error("no box");
  await page.mouse.move(start.x + 30, start.y + 30);
  await page.mouse.down();
  await page.mouse.move(start.x + 30 + canvas.width / 20, start.y + 30 + canvas.height / 20, {
    steps: 4,
  });
  await page.mouse.move(start.x + 30 + canvas.width / 10, start.y + 30 + canvas.height / 10, {
    steps: 4,
  });
  await page.mouse.up();
  // Selecting the box opened its group in the form.
  const group = editor.getByRole("group", { name: "Box" });
  await expect(group).toHaveAttribute("data-selected", "true");
  await near(group.getByLabel("X (%)"), 20);
  await near(group.getByLabel("Y (%)"), 20);
  await aligned();

  // The selected box has handles: the bottom-right one resizes to 30 % × 30 %.
  const se = handle.locator('[data-handle="se"]');
  const corner = await se.boundingBox();
  if (!corner) throw new Error("no handle");
  await page.mouse.move(corner.x + 5, corner.y + 5);
  await page.mouse.down();
  await page.mouse.move(corner.x + 5 + canvas.width / 10, corner.y + 5 + canvas.height / 10, {
    steps: 4,
  });
  await page.mouse.up();
  await near(group.getByLabel("Width (%)"), 30);
  await near(group.getByLabel("Height (%)"), 30);
  await aligned();

  // Arrows: 1 %, Shift 10 %.
  await handle.focus();
  const [x, y] = [
    Number(await group.getByLabel("X (%)").inputValue()),
    Number(await group.getByLabel("Y (%)").inputValue()),
  ];
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(group.getByLabel("X (%)")).toHaveValue(String(Math.round((x - 1) * 100) / 100));
  await expect(group.getByLabel("Y (%)")).toHaveValue(String(Math.round((y + 10) * 100) / 100));
  await aligned();

  // Nothing was saved; Discard brings the page back.
  const saved = async () =>
    (await (await request.get("/api/widgets")).json())
      .find((w: { id: string }) => w.id === id)
      .instances.find((i: { id: string }) => i.id === instance.id).data;
  expect(await saved()).toEqual({});
  await editor.getByRole("button", { name: "Discard changes" }).click();
  await expect(inner).toHaveCSS("left", "192px");
  await expect(inner).toHaveCSS("width", "384px");
  await aligned();

  // Hidden handles let the page through untouched.
  await editor.getByRole("button", { name: "Handles" }).click();
  await expect(handle).toHaveCount(0);
  await request.delete(`/api/widgets/${id}`);
});

test("the editor background: an OBS scene screenshot, retaken on Refresh (#415)", async ({
  page,
  request,
}) => {
  const id = uid("e2e").toLowerCase();
  await install(request, id);
  // Nothing listens on this port: OBS is "not connected".
  await request.put("/api/golive/obs", { data: { url: "ws://127.0.0.1:9/" } });
  await page.goto("/");
  await page.getByRole("link", { name: "Alerts & overlays" }).click();
  await page.getByRole("link", { name: "Overlay widgets" }).click();
  const card = page.getByRole("article", { name: "E2E widget" }).last();
  await card.getByRole("button", { name: "Edit E2E widget" }).click();
  const editor = page.getByRole("dialog", { name: "E2E widget" });
  const background = editor.getByLabel("Background");
  await expect(editor.getByText(/^OBS scenes unavailable: /)).toBeVisible();
  await expect(background.locator("option", { hasText: "OBS scene" })).toBeDisabled();

  // OBS comes up: Refresh lists its scenes in OBS's order.
  await request.put("/api/golive/obs", { data: { url: `${FAKE.replace("http", "ws")}/obs` } });
  const shots = async () =>
    ((await (await request.get(`${FAKE}/obs/requests`)).json()) as string[]).filter(
      (r) => r === "GetSourceScreenshot",
    ).length;
  const before = await shots();
  await editor.getByRole("button", { name: "Refresh" }).click();
  await expect(editor.getByText(/^OBS scenes unavailable/)).toBeHidden();
  await expect(background.locator("option")).toHaveText(["Checkerboard", "Gameplay", "BRB"]);
  await background.selectOption("Gameplay");
  const image = editor.locator(".hd-preview-bg");
  await expect(image).toHaveAttribute("src", /^data:image\/svg\+xml;base64,/);
  // It covers the canvas frame, under the page.
  const frame = await editor.locator(".hd-preview-canvas").boundingBox();
  expect(await image.boundingBox()).toEqual(frame);
  expect(await shots()).toBe(before + 1);
  await editor.getByRole("button", { name: "Refresh" }).click();
  await expect(editor.getByText("Done ✓")).toBeVisible();
  expect(await shots()).toBe(before + 2);
  // No polling.
  await page.waitForTimeout(1500);
  expect(await shots()).toBe(before + 2);

  await background.selectOption("");
  await expect(image).toHaveCount(0);
  await request.put("/api/golive/obs", { data: { url: null } });
  await request.delete(`/api/widgets/${id}`);
});

test("the editor has its own URL: deep link, Back, and unsaved changes ask on Back and Ctrl+1 (#440)", async ({
  page,
  request,
}) => {
  const id = uid("e2e").toLowerCase();
  const { instances } = await install(request, id);
  const instance = instances[0];
  if (!instance) throw new Error("no first instance");

  // A deep link opens it.
  const editor = page.getByRole("dialog", { name: "E2E widget" });
  await page.goto(`/overlays/widgets/${instance.id}`);
  await expect(editor).toBeVisible();

  // Opened from the section, the editor pushes its URL; Back closes it.
  await page.goto("/");
  await page.getByRole("link", { name: "Alerts & overlays" }).click();
  const card = page.getByRole("article", { name: "E2E widget" }).last();
  const edit = card.getByRole("button", { name: "Edit E2E widget" });
  await edit.click();
  await expect(editor).toBeVisible();
  await expect(page).toHaveURL(`/overlays/widgets/${instance.id}`);
  await page.goBack();
  await expect(editor).toBeHidden();
  await expect(page).toHaveURL("/overlays");
  await edit.click();

  // Unsaved changes: Back and a section switch ask first; dismissing keeps the editor and the draft.
  await editor.getByLabel("Title").fill("Not saved");
  await editor.getByRole("button", { name: "Back" }).focus();
  const questions: string[] = [];
  const answer = (accept: boolean) =>
    page.once("dialog", (d) => {
      questions.push(d.message());
      void (accept ? d.accept() : d.dismiss());
    });
  answer(false);
  // Not page.goBack(): a refused Back puts the URL back, so there is no navigation to wait for.
  await page.evaluate(() => history.back());
  await expect.poll(() => questions.length).toBe(1);
  await expect(page).toHaveURL(`/overlays/widgets/${instance.id}`);
  await expect(editor.getByLabel("Title")).toHaveValue("Not saved");
  answer(false);
  await page.keyboard.press("Control+1");
  await expect.poll(() => questions.length).toBe(2);
  await expect(editor).toBeVisible();
  await expect(page).toHaveURL(`/overlays/widgets/${instance.id}`);
  // Accepting leaves for Panel.
  answer(true);
  await page.keyboard.press("Control+1");
  await expect(editor).toBeHidden();
  await expect(page).toHaveURL("/");
  expect(questions).toEqual(Array(3).fill("You have unsaved changes. Leave without saving?"));
  await request.delete(`/api/widgets/${id}`);
});
