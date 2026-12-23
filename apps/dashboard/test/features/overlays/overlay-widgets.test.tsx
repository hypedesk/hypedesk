// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import type { Fields } from "@hypedesk/overlay-runtime";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { DRAFT_DELAY_MS } from "../../../src/features/overlays/draft.ts";
import { folderPayload, OverlayWidgets } from "../../../src/features/overlays/OverlayWidgets.tsx";
import { navigate } from "../../../src/lib/routes.ts";
import { recordingFetch, settle, withCore } from "../../support/helpers.ts";

const fields: Fields = {
  title: { type: "text", label: "Title", value: "Hi" },
  shadow: { type: "checkbox", label: "Shadow", value: false, group: "Style" },
  color: { type: "colorpicker", label: "Color", value: "#ffffff", group: "Style" },
  size: { type: "slider", label: "Size", value: 40, min: 10, max: 100, group: "Style" },
  ping: { type: "button", label: "Ping", value: "ping" },
  secret: { type: "hidden", value: 1 },
  alert1_enabled: { type: "checkbox", label: "On", value: true, group: "Alert 1" },
  alert1_type: {
    type: "dropdown",
    label: "Type",
    value: "follow",
    options: { follow: "Follow", tiktokGift: "Gift" },
    group: "Alert 1",
  },
  alert1_platform: {
    type: "dropdown",
    label: "Platform",
    value: "",
    options: { "": "All", twitch: "Twitch" },
    group: "Alert 1",
  },
  alert1_minAmount: { type: "number", label: "Min", value: 0, group: "Alert 1" },
  alert1_maxAmount: { type: "number", label: "Max", value: 0, group: "Alert 1" },
  alert1_video: { type: "video-input", label: "Video", value: "", group: "Alert 1" },
  box: {
    type: "rect",
    label: "Box",
    value: { x: 10, y: 10, width: 40, height: 20, anchor: "top-left" },
    lockAspect: true,
    group: "Layout",
  },
  bar: {
    type: "rect",
    label: "Bar",
    value: { x: 0, y: 90, width: 100, height: 10 },
    resize: "width",
    group: "Layout",
  },
};

function fakeApi(
  over: {
    installError?: object;
    network?: boolean;
    canvasStatus?: number;
    obsDown?: boolean;
    shotFails?: boolean;
    previewStatus?: number;
    draftStatus?: number;
    renameStatus?: number;
    /** Adds a widget that is not official, so it can be uninstalled. */
    thirdParty?: boolean;
    fields?: Fields;
  } = {},
) {
  const widget = {
    id: "alert-box",
    name: "Alert Box",
    author: "HypeDesk",
    version: "1.0.0",
    license: "MIT",
    permissions: { network: false },
    official: true,
    fields: over.fields ?? fields,
    data: {},
    assets: [{ path: "assets/follow.webm", type: "video-input" }],
    instances: [
      {
        id: "i1",
        widgetId: "alert-box",
        name: "Alerts – horizontal",
        data: {},
        canvas: "horizontal",
        url: "http://127.0.0.1:4849/w/i1/",
      },
      {
        id: "i2",
        widgetId: "alert-box",
        name: "Alerts – vertical",
        data: { alert1_type: "tiktokGift", alert1_minAmount: 100, alert1_maxAmount: 999 },
        canvas: "vertical",
        url: "http://127.0.0.1:4849/w/i2/",
      },
    ],
  };
  const mine = {
    id: "my-widget",
    name: "My Widget",
    author: "Someone",
    version: "2.0.0",
    license: "MIT",
    permissions: { network: false },
    official: false,
    fields: {},
    data: {},
    assets: [],
    instances: [],
  };
  const widgets = over.thirdParty ? [widget, mine] : [widget];
  return recordingFetch(({ path, method, body }, url) => {
    if (path === "/api/widgets" && method === "GET") return Response.json(widgets);
    if (method === "DELETE" && /^\/api\/widgets\/[^/]+$/.test(path)) {
      const at = widgets.findIndex((w) => w.id === path.split("/").pop());
      if (at >= 0) widgets.splice(at, 1);
      return new Response(null, { status: 204 });
    }
    if (path === "/api/golive/obs/scenes")
      return over.obsDown
        ? Response.json(
            {
              error: "source.unreachable",
              params: { service: "OBS", url: "ws://127.0.0.1:4455" },
            },
            { status: 502 },
          )
        : Response.json({ scenes: ["Gameplay", "BRB"] });
    if (path === "/api/golive/obs/screenshot")
      return over.shotFails
        ? Response.json(
            {
              error: "obs.requestFailed",
              params: { request: "GetSourceScreenshot", code: 600, comment: "No source" },
            },
            { status: 502 },
          )
        : Response.json({ image: `data:image/jpg;base64,${new URL(url).search.length}` });
    if (path === "/api/media")
      return Response.json([{ path: "pack/Follow.webm", type: "video-input", size: 1 }]);
    if (path === "/api/widgets" && method === "POST") {
      if (over.installError) return Response.json(over.installError, { status: 400 });
      return body.dryRun
        ? Response.json({
            id: "my-widget",
            name: "My Widget",
            author: "Someone",
            version: "2.0.0",
            license: "Personal use only",
            permissions: { network: over.network ?? true },
            exists: false,
          })
        : Response.json({}, { status: 201 });
    }
    const preview = /^\/api\/widgets\/instances\/([^/]+)\/preview$/.exec(path);
    if (preview && method === "POST")
      return over.previewStatus
        ? Response.json({ error: "x" }, { status: over.previewStatus })
        : Response.json(
            {
              token: `tok-${preview[1]}`,
              url: `http://127.0.0.1:4849/w/${preview[1]}/?preview=tok-${preview[1]}`,
            },
            { status: 201 },
          );
    if (/\/preview\/[^/]+$/.test(path) && method === "PUT" && over.draftStatus)
      return Response.json({ error: "x" }, { status: over.draftStatus });
    if (body?.canvas && over.canvasStatus)
      return Response.json({ error: "x" }, { status: over.canvasStatus });
    if (body?.name && over.renameStatus)
      return Response.json({ error: "x" }, { status: over.renameStatus });
  });
}

/** Waits (no fixed sleep) until the draft's batching delay has sent what `check` expects. */
const sent = (check: () => void) => waitFor(check, { timeout: DRAFT_DELAY_MS * 10 });
const mount = (api: ReturnType<typeof fakeApi>) =>
  render(<OverlayWidgets />, withCore(api.fetch, "http://127.0.0.1:4848"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a third-party widget is uninstalled from its page after confirming; official ones cannot be", async () => {
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  const api = fakeApi({ thirdParty: true });
  mount(api);
  await settle();
  expect(screen.getByRole("article", { name: "Alert Box" })).toBeTruthy();
  // Only the one that is not official has the button.
  const uninstall = screen.getByRole("button", { name: "Uninstall widget" });
  expect(
    within(screen.getByRole("article", { name: "My Widget" })).getByRole("button", {
      name: "Uninstall widget",
    }),
  ).toBe(uninstall);
  // Cancelling keeps it.
  fireEvent.click(uninstall);
  await settle();
  expect(confirm).toHaveBeenCalledOnce();
  expect(api.calls.some((c) => c.method === "DELETE")).toBe(false);
  expect(screen.getByRole("article", { name: "My Widget" })).toBeTruthy();
  // Confirming calls the core, and the widget is gone once the list reloads.
  confirm.mockReturnValue(true);
  fireEvent.click(uninstall);
  await settle();
  expect(api.calls).toContainEqual({
    method: "DELETE",
    path: "/api/widgets/my-widget",
    body: undefined,
  });
  expect(screen.queryByRole("article", { name: "My Widget" })).toBeNull();
  expect(screen.getByRole("article", { name: "Alert Box" })).toBeTruthy();
});

test("the actions menu renames in place, and Enter saves the name", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  const actions = screen.getByRole("button", { name: "Actions for Alerts – horizontal" });
  fireEvent.click(actions);
  fireEvent.click(screen.getByRole("button", { name: "Rename Alerts – horizontal" }));
  // Rename closes the menu and edits the name in place.
  expect(actions.getAttribute("aria-expanded")).toBe("false");
  const input = screen.getByLabelText("Widget name") as HTMLInputElement;
  expect(input.value).toBe("Alerts – horizontal");
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "Main" } });
  fireEvent.keyDown(input, { key: "Enter" });
  await settle();
  expect(api.calls).toContainEqual({
    method: "PUT",
    path: "/api/widgets/instances/i1",
    body: { name: "Main" },
  });
});

test.each([
  ["confirmed", true],
  ["cancelled", false],
])("Remove asks first: %s", async (_, yes) => {
  const confirm = vi.fn(() => yes);
  vi.stubGlobal("confirm", confirm);
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Actions for Alerts – vertical" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove Alerts – vertical" }));
  await settle();
  expect(confirm).toHaveBeenCalledOnce();
  expect(api.calls.filter((c) => c.method === "DELETE")).toEqual(
    yes ? [{ method: "DELETE", path: "/api/widgets/instances/i2", body: undefined }] : [],
  );
});

test("Edit opens the editor: the form and a sandboxed preview session; Escape ends it and returns focus", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  const edit = screen.getByRole("button", { name: "Edit Alerts – horizontal" });
  edit.focus();
  fireEvent.click(edit);
  const editor = screen.getByRole("dialog", { name: "Alerts – horizontal" });
  expect(editor.getAttribute("aria-modal")).toBe("true");
  expect(document.activeElement).toBe(within(editor).getByRole("button", { name: "Back" }));
  // The form and the preview side by side.
  expect((within(editor).getByLabelText("Title") as HTMLInputElement).value).toBe("Hi");
  // The preview is a preview session of the instance (#410), not its OBS URL.
  await settle();
  expect(api.calls).toContainEqual({
    method: "POST",
    path: "/api/widgets/instances/i1/preview",
    body: undefined,
  });
  const frame = within(editor).getByTitle("Preview of Alerts – horizontal") as HTMLIFrameElement;
  expect(frame.src).toBe("http://127.0.0.1:4849/w/i1/?preview=tok-i1");
  // Another origin than the dashboard, so it can keep its own; no popups, dialogs or top navigation.
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
  expect(frame.getAttribute("width")).toBe("1920");
  expect(frame.getAttribute("height")).toBe("1080");
  // Escape closes it, ends the session, and focus goes back to Edit.
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(edit);
  await settle();
  expect(api.calls).toContainEqual({
    method: "DELETE",
    path: "/api/widgets/instances/i1/preview/tok-i1",
    body: undefined,
  });
  // So does Back; the stored canvas of the other instance is used.
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – vertical" }));
  await settle();
  const vertical = screen.getByTitle("Preview of Alerts – vertical");
  expect(vertical.getAttribute("width")).toBe("1080");
  expect(vertical.getAttribute("height")).toBe("1920");
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the canvas toggle stores 16:9 / 9:16 per instance, without changing the URL", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  fireEvent.click(screen.getByRole("button", { name: "9:16" }));
  await settle();
  expect(api.calls).toContainEqual({
    method: "PUT",
    path: "/api/widgets/instances/i1",
    body: { canvas: "vertical" },
  });
  const frame = screen.getByTitle("Preview of Alerts – horizontal") as HTMLIFrameElement;
  expect(frame.getAttribute("width")).toBe("1080");
  expect(frame.src).toBe("http://127.0.0.1:4849/w/i1/?preview=tok-i1");
  expect(screen.getByRole("button", { name: "9:16" }).getAttribute("aria-pressed")).toBe("true");
  // Still open after the list reloads.
  expect(screen.getByRole("dialog", { name: "Alerts – horizontal" })).toBeTruthy();
});

test("a failed canvas change keeps the canvas and says so", async () => {
  mount(fakeApi({ canvasStatus: 500 }));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "9:16" }));
  await settle();
  expect(screen.getByText("Something went wrong. Try again.")).toBeTruthy();
  expect(screen.getByTitle("Preview of Alerts – horizontal").getAttribute("width")).toBe("1920");
  expect(screen.getByRole("button", { name: "16:9" }).getAttribute("aria-pressed")).toBe("true");
});

test("the preview background: checkerboard, or a screenshot of an OBS scene, retaken on Refresh", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  await settle();
  const editor = screen.getByRole("dialog", { name: "Alerts – horizontal" });
  const shots = () => api.calls.filter((c) => c.path === "/api/golive/obs/screenshot").length;
  const bg = () => editor.querySelector<HTMLImageElement>(".hd-preview-bg");
  const select = within(editor).getByLabelText("Background") as HTMLSelectElement;
  expect(select.value).toBe("");
  expect([...select.options].map((o) => o.text)).toEqual(["Checkerboard", "Gameplay", "BRB"]);
  expect(bg()).toBeNull();
  expect(shots()).toBe(0);
  // Picking a scene takes one screenshot: pending first, then it fills the canvas.
  fireEvent.change(select, { target: { value: "Gameplay" } });
  expect(within(editor).getByText("Taking a screenshot…").getAttribute("role")).toBe("status");
  await settle();
  expect(bg()?.getAttribute("src")).toMatch(/^data:image\/jpg;base64,/);
  expect(api.calls).toContainEqual({
    method: "GET",
    path: "/api/golive/obs/screenshot",
    body: undefined,
  });
  expect(shots()).toBe(1);
  // Refresh takes a new one; nothing else polls OBS.
  fireEvent.click(within(editor).getByRole("button", { name: "Refresh" }));
  await settle();
  expect(shots()).toBe(2);
  expect(within(editor).getByText("Done ✓")).toBeTruthy();
  // The background stays when the canvas changes, and goes back to the checkerboard on request.
  fireEvent.click(within(editor).getByRole("button", { name: "9:16" }));
  await settle();
  expect(bg()).not.toBeNull();
  fireEvent.change(select, { target: { value: "" } });
  expect(bg()).toBeNull();
  expect(shots()).toBe(2);
});

test("OBS not connected: the OBS scenes are disabled with the translated reason", async () => {
  const api = fakeApi({ obsDown: true });
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  await settle();
  const select = screen.getByLabelText("Background") as HTMLSelectElement;
  const obs = [...select.options].find((o) => o.text === "OBS scene");
  expect(obs?.disabled).toBe(true);
  const reason = document.getElementById(select.getAttribute("aria-describedby") ?? "");
  expect(reason?.textContent).toBe(
    "OBS scenes unavailable: Cannot reach OBS at ws://127.0.0.1:4455.",
  );
});

test("a failed screenshot shows the translated error and keeps the checkerboard", async () => {
  mount(fakeApi({ shotFails: true }));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  await settle();
  fireEvent.change(screen.getByLabelText("Background"), { target: { value: "Gameplay" } });
  await settle();
  expect(screen.getByRole("alert").textContent).toBe("GetSourceScreenshot: 600 No source");
  expect(document.querySelector(".hd-preview-bg")).toBeNull();
});

test("clicking the name edits it; Escape cancels without saving; a failed save keeps the editor and says so", async () => {
  const api = fakeApi({ renameStatus: 500 });
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Alerts – vertical" }));
  fireEvent.change(screen.getByLabelText("Widget name"), { target: { value: "Nope" } });
  fireEvent.keyDown(screen.getByLabelText("Widget name"), { key: "Escape" });
  expect(screen.queryByLabelText("Widget name")).toBeNull();
  expect(screen.getByRole("button", { name: "Alerts – vertical" })).toBeTruthy();
  expect(api.calls.some((c) => c.method === "PUT")).toBe(false);

  fireEvent.click(screen.getByRole("button", { name: "Alerts – vertical" }));
  fireEvent.change(screen.getByLabelText("Widget name"), { target: { value: "New" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await settle();
  expect(screen.getByLabelText("Widget name")).toBeTruthy();
  expect(screen.getByText("Something went wrong. Try again.")).toBeTruthy();
});

test("the menu works from the keyboard: focus moves in, arrows move, Escape returns", async () => {
  mount(fakeApi());
  await settle();
  const actions = screen.getByRole("button", { name: "Actions for Alerts – horizontal" });
  actions.focus();
  fireEvent.click(actions);
  const rename = screen.getByRole("button", { name: "Rename Alerts – horizontal" });
  expect(document.activeElement).toBe(rename);
  fireEvent.keyDown(rename, { key: "ArrowDown" });
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Remove Alerts – horizontal" }),
  );
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowDown" });
  expect(document.activeElement).toBe(rename); // wraps around
  fireEvent.keyDown(rename, { key: "ArrowUp" });
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Remove Alerts – horizontal" }),
  );
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
  expect(actions.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: "Rename Alerts – horizontal" })).toBeNull();
  expect(document.activeElement).toBe(actions);
});

test("adds an instance", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.change(screen.getByLabelText("Name of the new widget"), {
    target: { value: "Alerts – phone" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  await settle();
  expect(api.calls).toContainEqual({
    method: "POST",
    path: "/api/widgets/alert-box/instances",
    body: { name: "Alerts – phone" },
  });
});

test("the form is generated from fields.json and saves only what differs, per instance", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – vertical" }));
  expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Hi");
  expect(screen.queryByLabelText("secret")).toBeNull();
  // The media picker offers the widget's own files and the library, by field type.
  const video = screen.getByLabelText("Video") as HTMLInputElement;
  const options = [
    ...document.querySelectorAll(`#${CSS.escape(video.getAttribute("list") ?? "")} option`),
  ].map((o) => o.getAttribute("value"));
  expect(options).toEqual(["assets/follow.webm", "library:pack/Follow.webm"]);

  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Vertical" } });
  fireEvent.click(screen.getByLabelText("Shadow"));
  fireEvent.change(video, { target: { value: "library:pack/Follow.webm" } });
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await settle();
  expect(api.calls).toContainEqual({
    method: "PUT",
    path: "/api/widgets/instances/i2",
    body: {
      data: {
        title: "Vertical",
        shadow: true,
        alert1_type: "tiktokGift",
        alert1_minAmount: 100,
        alert1_maxAmount: 999,
        alert1_video: "library:pack/Follow.webm",
      },
    },
  });

  fireEvent.click(screen.getByRole("button", { name: "Ping" }));
  await settle();
  expect(api.calls).toContainEqual({
    method: "POST",
    path: "/api/widgets/instances/i2/button",
    body: { field: "ping" },
  });
});

test("an invalid value is shown and not saved", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  fireEvent.change(screen.getByLabelText("Color"), { target: { value: "red;}" } });
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await settle();
  expect(screen.getByRole("alert").textContent).toContain("Color: expected a color");
  expect(api.calls.some((c) => c.method === "PUT")).toBe(false);
});

test("a rect is numeric inputs plus an anchor picker, clamped on save", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  const box = within(screen.getByRole("group", { name: "Box" }));
  const input = (name: string) => box.getByLabelText(name) as HTMLInputElement;
  expect(input("X (%)").value).toBe("10");
  expect(input("Height (%)").value).toBe("20");
  // lockAspect: the height follows the width.
  fireEvent.change(input("Width (%)"), { target: { value: "80" } });
  expect(input("Height (%)").value).toBe("40");
  fireEvent.change(input("X (%)"), { target: { value: "50" } });
  const anchor = box.getByLabelText("Anchor") as HTMLSelectElement;
  expect(anchor.options).toHaveLength(9);
  fireEvent.change(anchor, { target: { value: "bottom-center" } });
  // resize: "width" leaves only the width; no anchor in the default, so no picker.
  const bar = within(screen.getByRole("group", { name: "Bar" }));
  expect((bar.getByLabelText("Height (%)") as HTMLInputElement).disabled).toBe(true);
  expect((bar.getByLabelText("Width (%)") as HTMLInputElement).disabled).toBe(false);
  expect(bar.queryByLabelText("Anchor")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
  await settle();
  expect(api.calls).toContainEqual({
    method: "PUT",
    path: "/api/widgets/instances/i1",
    body: { data: { box: { x: 20, y: 10, width: 80, height: 40, anchor: "bottom-center" } } },
  });
});

/** Opens the editor of i1 with the preview loaded; the canvas frame measures 1000 × 500 px. */
async function openEditor(api: ReturnType<typeof fakeApi>) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    width: 1000,
    height: 500,
  } as DOMRect);
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  await settle();
  fireEvent.load(screen.getByTitle("Preview of Alerts – horizontal"));
  return within(screen.getByRole("dialog", { name: "Alerts – horizontal" }));
}

const drag = (el: Element, from: [number, number], to: [number, number], shiftKey = false) => {
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: from[0], clientY: from[1] });
  fireEvent.pointerMove(el, { pointerId: 1, clientX: to[0], clientY: to[1], shiftKey });
  fireEvent.pointerUp(el, { pointerId: 1, clientX: to[0], clientY: to[1] });
};

test("each rect field is a labelled box over the preview; dragging it is a draft that Discard reverts (#413)", async () => {
  const api = fakeApi();
  const editor = await openEditor(api);
  const box = editor.getByRole("button", { name: "Box" });
  const bar = editor.getByRole("button", { name: "Bar" });
  // Percent of the canvas frame, over the iframe.
  expect(box.style.left).toBe("10%");
  expect(box.style.top).toBe("10%");
  expect(box.style.width).toBe("40%");
  expect(box.style.height).toBe("20%");
  expect(bar.style.top).toBe("90%");
  // 100 × 50 px of a 1000 × 500 px frame is 10 % × 10 %.
  drag(box, [150, 75], [250, 125]);
  expect(box.style.left).toBe("20%");
  const group = within(editor.getByRole("group", { name: "Box" }));
  expect((group.getByLabelText("X (%)") as HTMLInputElement).value).toBe("20");
  expect((group.getByLabelText("Y (%)") as HTMLInputElement).value).toBe("20");
  expect(editor.getByText("Unsaved changes")).toBeTruthy();
  const path = "/api/widgets/instances/i1/preview/tok-i1";
  await sent(() =>
    expect(api.calls.filter((c) => c.path === path).at(-1)?.body).toEqual({
      data: { box: { x: 20, y: 20, width: 40, height: 20, anchor: "top-left" } },
    }),
  );
  expect(api.calls.filter((c) => c.path === "/api/widgets/instances/i1")).toEqual([]);
  fireEvent.click(editor.getByRole("button", { name: "Discard changes" }));
  await settle();
  expect(box.style.left).toBe("10%");
  expect(api.calls.filter((c) => c.path === path).at(-1)?.body).toEqual({ data: {} });
});

test("handles resize within resize, lockAspect and min; edges snap to the canvas", async () => {
  const api = fakeApi();
  const editor = await openEditor(api);
  const box = editor.getByRole("button", { name: "Box" });
  const bar = editor.getByRole("button", { name: "Bar" });
  const handles = (el: HTMLElement) =>
    [...el.querySelectorAll("[data-handle]")].map((h) => h.getAttribute("data-handle"));
  // Handles show on the selected box only.
  expect(handles(box)).toEqual([]);
  fireEvent.pointerDown(bar, { pointerId: 1, button: 0, clientX: 500, clientY: 475 });
  fireEvent.pointerUp(bar, { pointerId: 1, clientX: 500, clientY: 475 });
  // resize: "width" → left and right only.
  expect(handles(bar)).toEqual(["e", "w"]);
  const w = bar.querySelector('[data-handle="w"]') as Element;
  drag(w, [0, 475], [200, 475]);
  expect(bar.style.left).toBe("20%");
  expect(bar.style.width).toBe("80%");
  expect(bar.style.height).toBe("10%");
  // lockAspect → corners only; the ratio is kept.
  fireEvent.focus(box);
  expect(handles(box)).toEqual(["nw", "ne", "se", "sw"]);
  drag(box.querySelector('[data-handle="se"]') as Element, [500, 150], [600, 160]);
  expect(box.style.width).toBe("50%");
  expect(box.style.height).toBe("25%");
  // Snapping: 8 px of a 1000 px frame. 4 px away from nothing: no snap.
  drag(box, [150, 75], [146, 75]);
  expect(box.style.left).toBe("9.6%");
  // The center lands at 49.5 % → snapped to 50 %.
  drag(box, [150, 75], [299, 75]);
  expect(box.style.left).toBe("25%");
});

test("arrows move the focused box 1 %, Shift+arrows 10 %; selection follows the form and back", async () => {
  const api = fakeApi();
  const editor = await openEditor(api);
  const box = editor.getByRole("button", { name: "Box" });
  const bar = editor.getByRole("button", { name: "Bar" });
  expect(box.getAttribute("aria-roledescription")).toBe("movable box");
  expect(box.getAttribute("aria-describedby")).toBeTruthy();
  box.focus();
  fireEvent.keyDown(box, { key: "ArrowRight" });
  fireEvent.keyDown(box, { key: "ArrowDown", shiftKey: true });
  const group = editor.getByRole("group", { name: "Box" });
  expect((within(group).getByLabelText("X (%)") as HTMLInputElement).value).toBe("11");
  expect((within(group).getByLabelText("Y (%)") as HTMLInputElement).value).toBe("20");
  // Selecting a box marks its field in the form, in an open group.
  expect(box.getAttribute("aria-pressed")).toBe("true");
  expect(group.getAttribute("data-selected")).toBe("true");
  expect(group.closest("details")?.open).toBe(true);
  // Focus in the form selects the box.
  const barGroup = editor.getByRole("group", { name: "Bar" });
  fireEvent.focus(within(barGroup).getByLabelText("Width (%)"));
  expect(bar.getAttribute("aria-pressed")).toBe("true");
  expect(box.getAttribute("aria-pressed")).toBe("false");
  expect(barGroup.getAttribute("data-selected")).toBe("true");
  expect(group.getAttribute("data-selected")).toBeNull();
});

test("the handles can be hidden; a widget without rect fields has no toggle", async () => {
  const api = fakeApi();
  const editor = await openEditor(api);
  const toggle = editor.getByRole("button", { name: "Handles" });
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  expect(editor.queryByRole("button", { name: "Box" })).toBeNull();
  fireEvent.click(toggle);
  expect(editor.getByRole("button", { name: "Box" })).toBeTruthy();
  cleanup();
  const { box: _b, bar: _r, ...plain } = fields;
  const other = await openEditor(fakeApi({ fields: plain }));
  expect(other.queryByRole("button", { name: "Handles" })).toBeNull();
});

test("a change is a draft: only the preview gets it, batched; Discard restores, Save writes (#411)", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  await settle();
  const editor = within(screen.getByRole("dialog", { name: "Alerts – horizontal" }));
  const path = "/api/widgets/instances/i1/preview/tok-i1";
  const drafts = () => api.calls.filter((c) => c.method === "PUT" && c.path === path);
  const saves = () => api.calls.filter((c) => c.path === "/api/widgets/instances/i1");
  const discard = editor.getByRole("button", { name: "Discard changes" }) as HTMLButtonElement;
  const size = editor.getByLabelText("Size") as HTMLInputElement;
  expect(discard.disabled).toBe(true);
  expect(editor.queryByText("Unsaved changes")).toBeNull();
  // A slider fires on every move: the preview gets the latest value once per delay.
  for (const v of ["20", "30", "70"]) fireEvent.change(size, { target: { value: v } });
  expect(drafts()).toEqual([]);
  await sent(() =>
    expect(drafts()).toEqual([{ method: "PUT", path, body: { data: { size: 70 } } }]),
  );
  expect(saves()).toEqual([]);
  expect(editor.getByText("Unsaved changes")).toBeTruthy();
  expect(discard.disabled).toBe(false);
  // Discard: the saved values, in the form and in the preview.
  fireEvent.click(discard);
  await settle();
  expect(size.value).toBe("40");
  expect(drafts().at(-1)?.body).toEqual({ data: {} });
  expect(editor.queryByText("Unsaved changes")).toBeNull();
  expect(discard.disabled).toBe(true);
  // Save writes the instance; the draft is now the saved state.
  fireEvent.change(editor.getByLabelText("Title"), { target: { value: "Draft" } });
  fireEvent.click(editor.getByRole("button", { name: "Save settings" }));
  await settle();
  expect(saves()).toEqual([
    { method: "PUT", path: "/api/widgets/instances/i1", body: { data: { title: "Draft" } } },
  ]);
  expect(editor.queryByText("Unsaved changes")).toBeNull();
  expect(discard.disabled).toBe(true);
  await sent(() => expect(drafts().at(-1)?.body).toEqual({ data: { title: "Draft" } }));
});

test("changes made before the preview session opens reach it once it does", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – vertical" }));
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Early" } });
  await settle();
  await sent(() =>
    expect(api.calls).toContainEqual({
      method: "PUT",
      path: "/api/widgets/instances/i2/preview/tok-i2",
      body: {
        data: {
          title: "Early",
          alert1_type: "tiktokGift",
          alert1_minAmount: 100,
          alert1_maxAmount: 999,
        },
      },
    }),
  );
});

test("leaving with unsaved changes asks first: Back, Escape, another instance, the window", async () => {
  const ask = vi.fn(() => false);
  vi.stubGlobal("confirm", ask);
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  await settle();
  const unload = () => {
    const e = new Event("beforeunload", { cancelable: true });
    dispatchEvent(e);
    return e.defaultPrevented;
  };
  expect(unload()).toBe(false);
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Unsaved" } });
  // Each way out asks; "Cancel" keeps the editor and the draft.
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(ask).toHaveBeenLastCalledWith("You have unsaved changes. Leave without saving?");
  fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – vertical" }));
  expect(ask).toHaveBeenCalledTimes(3);
  expect(screen.getByRole("dialog", { name: "Alerts – horizontal" })).toBeTruthy();
  expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Unsaved");
  expect(unload()).toBe(true);
  // "OK" leaves without saving.
  ask.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – vertical" }));
  expect(screen.getByRole("dialog", { name: "Alerts – vertical" })).toBeTruthy();
  expect(api.calls.some((c) => c.path === "/api/widgets/instances/i1")).toBe(false);
  // Nothing unsaved: no question.
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(ask).toHaveBeenCalledTimes(4);
  expect(unload()).toBe(false);
});

test("the editor has its own URL: Edit pushes it, Back closes it, leaving ends the session", async () => {
  const api = fakeApi();
  history.replaceState(null, "", "/overlays/widgets?view=dock");
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  expect(location.pathname + location.search).toBe("/overlays/widgets/i1?view=dock");
  expect(screen.getByRole("dialog", { name: "Alerts – horizontal" })).toBeTruthy();
  // The browser's Back closes it.
  act(() => history.back());
  await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(location.pathname).toBe("/overlays/widgets");
  // Leaving the editor by any route (here another section) ends its preview session (#410).
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – vertical" }));
  await settle();
  act(() => void navigate({ section: "stream" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await settle();
  expect(api.calls).toContainEqual({
    method: "DELETE",
    path: "/api/widgets/instances/i2/preview/tok-i2",
    body: undefined,
  });
});

test("a deep link opens the editor once the list loads; an unknown instance is replaced", async () => {
  history.replaceState(null, "", "/overlays/widgets/i2");
  const first = mount(fakeApi());
  await settle();
  expect(screen.getByRole("dialog", { name: "Alerts – vertical" })).toBeTruthy();
  first.unmount();
  history.replaceState(null, "", "/overlays/widgets/gone");
  const length = history.length;
  mount(fakeApi());
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(location.pathname).toBe("/overlays/widgets");
  expect(history.length).toBe(length);
});

test("unsaved changes also ask on Back and on a section switch", async () => {
  const ask = vi.fn(() => false);
  vi.stubGlobal("confirm", ask);
  history.replaceState(null, "", "/overlays/widgets");
  mount(fakeApi());
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  await settle();
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Unsaved" } });
  // A section switch (the rail, the bottom bar, Ctrl+1…5 all navigate()): "Cancel" stays.
  act(() => void navigate({ section: "panel" }));
  expect(ask).toHaveBeenCalledTimes(1);
  expect(location.pathname).toBe("/overlays/widgets/i1");
  // Back: "Cancel" puts the URL back and keeps the draft.
  act(() => history.back());
  await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
  expect(location.pathname).toBe("/overlays/widgets/i1");
  expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Unsaved");
  // "OK" leaves.
  ask.mockReturnValue(true);
  act(() => void navigate({ section: "panel" }));
  expect(location.pathname).toBe("/");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a draft the preview did not get says so", async () => {
  mount(fakeApi({ draftStatus: 500 }));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  await settle();
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Lost" } });
  await sent(() =>
    expect(screen.getByRole("alert").textContent).toBe(
      "The preview did not get your last change. Is HypeDesk open?",
    ),
  );
});

test("Test alerts is one picker (type + platform + tier) and a single Test live button", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  const pick = screen.getByLabelText("Alert to test") as HTMLSelectElement;
  expect([...pick.options].map((o) => o.textContent)).toEqual([
    "Follow (Twitch)",
    "TikTok gift · 100–999",
  ]);
  // Outside the editor there is no preview: only "Test live", through the queue.
  expect(screen.queryByRole("button", { name: "Test" })).toBeNull();
  const test = screen.getByRole("button", { name: "Test live" });
  expect(screen.getByText(/shows on stream/)).toBeTruthy();
  fireEvent.click(test);
  await settle();
  expect(api.calls).toContainEqual({
    method: "POST",
    path: "/api/alerts/test",
    body: { type: "follow", platform: "twitch", label: "Alert 1" },
  });
  fireEvent.change(pick, { target: { value: pick.options[1]?.value } });
  fireEvent.click(test);
  await settle();
  expect(api.calls).toContainEqual({
    method: "POST",
    path: "/api/alerts/test",
    body: expect.objectContaining({ type: "tiktokGift", platform: "tiktok", amount: 100 }),
  });
  expect(screen.queryByRole("button", { name: /^Test Follow/ })).toBeNull();
});

test("the editor's Test fires into its preview only; Test live goes through the queue", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – vertical" }));
  const editor = screen.getByRole("dialog", { name: "Alerts – vertical" });
  // No session yet: nothing to test into.
  const test = within(editor).getByRole("button", { name: "Test" }) as HTMLButtonElement;
  expect(test.disabled).toBe(true);
  await settle();
  expect(test.disabled).toBe(false);
  // This instance's own variations only.
  const pick = within(editor).getByLabelText("Alert to test") as HTMLSelectElement;
  expect([...pick.options].map((o) => o.textContent)).toEqual(["TikTok gift · 100–999"]);
  fireEvent.click(test);
  await settle();
  expect(api.calls).toContainEqual({
    method: "POST",
    path: "/api/widgets/instances/i2/preview/tok-i2/test",
    body: expect.objectContaining({ type: "tiktokGift", platform: "tiktok", amount: 100 }),
  });
  expect(api.calls.some((c) => c.path === "/api/alerts/test")).toBe(false);
  fireEvent.click(within(editor).getByRole("button", { name: "Test live" }));
  await settle();
  expect(api.calls).toContainEqual({
    method: "POST",
    path: "/api/alerts/test",
    body: expect.objectContaining({ type: "tiktokGift", platform: "tiktok", amount: 100 }),
  });
});

test("a preview session that cannot open says so and keeps Test off", async () => {
  mount(fakeApi({ previewStatus: 500 }));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Edit Alerts – horizontal" }));
  await settle();
  const editor = screen.getByRole("dialog", { name: "Alerts – horizontal" });
  expect(within(editor).getByRole("alert").textContent).toBe(
    "The preview could not start. Is HypeDesk open?",
  );
  expect((within(editor).getByRole("button", { name: "Test" }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  expect(within(editor).queryByTitle("Preview of Alerts – horizontal")).toBeNull();
});

test("installing a .zip previews name, author, license and the network permission first", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  const zip = new File([new Uint8Array([80, 75, 3, 4])], "w.zip");
  fireEvent.change(screen.getByTestId("install-zip"), { target: { files: [zip] } });
  await settle();
  const preview = screen.getByRole("region", { name: "Widget to install" });
  expect(preview.textContent).toContain("My Widget");
  expect(preview.textContent).toContain("By Someone");
  expect(preview.textContent).toContain("License: Personal use only");
  expect(preview.textContent).toContain("may load scripts");
  expect(api.calls.filter((c) => c.method === "POST" && c.path === "/api/widgets")).toEqual([
    { method: "POST", path: "/api/widgets", body: { zip: "UEsDBA==", dryRun: true } },
  ]);
  fireEvent.click(within(preview).getByRole("button", { name: "Install" }));
  await settle();
  expect(api.calls).toContainEqual({
    method: "POST",
    path: "/api/widgets",
    body: { zip: "UEsDBA==", replace: false },
  });
  expect(screen.queryByRole("region", { name: "Widget to install" })).toBeNull();
});

test("an invalid widget shows the core's issues and is not installed", async () => {
  const api = fakeApi({
    installError: {
      error: "invalid_widget",
      issues: [{ file: "fields.json", message: "not valid JSON" }],
    },
  });
  mount(api);
  await settle();
  fireEvent.change(screen.getByTestId("install-zip"), {
    target: { files: [new File(["x"], "w.zip")] },
  });
  await settle();
  expect(screen.getByRole("alert").textContent).toContain("fields.json: not valid JSON");
  expect(screen.queryByRole("region", { name: "Widget to install" })).toBeNull();
});

test("a picked folder sends its files relative to it, without hidden files", async () => {
  const file = (path: string, text: string) => {
    const f = new File([text], path.split("/").pop() ?? path);
    Object.defineProperty(f, "webkitRelativePath", { value: path });
    return f;
  };
  expect(
    await folderPayload([
      file("pack/widget.json", "{}"),
      file("pack/assets/a.png", "a"),
      file("pack/.DS_Store", "x"),
    ]),
  ).toEqual({ files: { "widget.json": "e30=", "assets/a.png": "YQ==" } });
});
