// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { i18n } from "../src/i18n.ts";
import { ObsSettings, WidgetObsUrls } from "../src/ObsSettings.tsx";
import { settle } from "./helpers.ts";

function fakeApi(result = "connected") {
  const state = {
    password: "not set",
    url: "ws://127.0.0.1:4455",
    calls: [] as { method: string; path: string; body?: unknown }[],
  };
  const fetch = async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    state.calls.push({ method, path, body });
    if (path === "/api/secrets/obs.password") state.password = method === "PUT" ? "set" : "not set";
    if (path === "/api/golive/obs" && method === "PUT")
      state.url = body.url ?? "ws://127.0.0.1:4455";
    if (path === "/api/golive/obs/test") return Response.json({ result });
    if (method !== "GET") return new Response(null, { status: 204 });
    if (path === "/api/golive/obs") return Response.json({ url: state.url });
    return Response.json({
      secrets: { persistent: true, status: { "obs.password": state.password } },
    });
  };
  return { state, fetch: fetch as typeof globalThis.fetch };
}

const mount = (api: ReturnType<typeof fakeApi>) =>
  render(<ObsSettings base="http://127.0.0.1:4848" fetch={api.fetch} />);

test("saves the OBS password write-only, shows only set / not set, and clears it", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  expect(screen.getByText("Not set")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("OBS WebSocket password"), {
    target: { value: "hunter2" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save password" }));
  await settle();
  expect(api.state.calls).toContainEqual({
    method: "PUT",
    path: "/api/secrets/obs.password",
    body: { value: "hunter2" },
  });
  expect(screen.getByText("Set")).toBeTruthy();
  expect((screen.getByLabelText("OBS WebSocket password") as HTMLInputElement).value).toBe("");
  expect(document.body.innerHTML).not.toContain("hunter2");

  fireEvent.click(screen.getByRole("button", { name: "Clear password" }));
  await settle();
  expect(api.state.calls).toContainEqual(
    expect.objectContaining({ method: "DELETE", path: "/api/secrets/obs.password" }),
  );
  expect(screen.getByText("Not set")).toBeTruthy();
});

test("saves a custom URL, and an empty one goes back to the default", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  const url = screen.getByLabelText("OBS WebSocket URL") as HTMLInputElement;
  expect(url.value).toBe("ws://127.0.0.1:4455");
  fireEvent.change(url, { target: { value: "ws://192.168.1.5:4455" } });
  fireEvent.click(screen.getByRole("button", { name: "Save URL" }));
  await settle();
  expect(api.state.url).toBe("ws://192.168.1.5:4455");
  fireEvent.change(url, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save URL" }));
  await settle();
  expect(api.state.calls).toContainEqual({
    method: "PUT",
    path: "/api/golive/obs",
    body: { url: null },
  });
});

test.each([
  ["connected", "Connected to OBS."],
  ["wrong_password", "OBS rejected the password (or it needs one)."],
  ["unreachable", "OBS is not reachable. Is OBS open with the WebSocket server enabled?"],
])("test connection shows %s", async (result, text) => {
  const api = fakeApi(result);
  mount(api);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
  await settle();
  expect(screen.getByText(text).getAttribute("role")).toBe("status");
  expect(api.state.calls).toContainEqual({
    method: "POST",
    path: "/api/golive/obs/test",
    body: { url: "ws://127.0.0.1:4455" },
  });
});

const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
afterEach(async () => {
  if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  await i18n.changeLanguage("en");
});
const stubClipboard = (value: unknown) =>
  Object.defineProperty(navigator, "clipboard", { configurable: true, value });

test("lists the OBS browser URLs on loopback and copies each one", async () => {
  const copied: string[] = [];
  stubClipboard({ writeText: async (text: string) => void copied.push(text) });
  // Opened from a phone on the LAN: OBS runs on the core's PC, so the URLs use loopback.
  render(<ObsSettings base="http://192.168.1.20:4848" fetch={fakeApi().fetch} />);
  await settle();
  expect(screen.getByText("http://127.0.0.1:4848/overlay/chat")).toBeTruthy();
  expect(screen.getByText("http://127.0.0.1:4848/?view=dock")).toBeTruthy();
  expect(screen.getByText("http://127.0.0.1:4848/overlay/alerts")).toBeTruthy();
  expect(screen.getByText("http://127.0.0.1:4848/overlay/alerts?canvas=v")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Copy chat overlay URL" }));
  await settle();
  expect(screen.getByText("Copied ✓")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Copy dock URL" }));
  await settle();
  expect(copied).toEqual([
    "http://127.0.0.1:4848/overlay/chat",
    "http://127.0.0.1:4848/?view=dock",
  ]);
});

test("adds ?lang to the chat overlay URL when the UI is not in English", async () => {
  await i18n.changeLanguage("es");
  mount(fakeApi());
  await settle();
  expect(screen.getByText("http://127.0.0.1:4848/overlay/chat?lang=es")).toBeTruthy();
  expect(screen.getByText("http://127.0.0.1:4848/overlay/alerts?lang=es&canvas=v")).toBeTruthy();
  expect(screen.getByText("http://127.0.0.1:4848/?view=dock")).toBeTruthy();
});

test("without a clipboard (non-secure origin) it selects the URL and says so", async () => {
  stubClipboard(undefined);
  mount(fakeApi());
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Copy dock URL" }));
  await settle();
  expect(screen.getByText(/Could not copy. The text is selected/)).toBeTruthy();
  expect(String(window.getSelection())).toBe("http://127.0.0.1:4848/?view=dock");
});

test("a failed save says so next to the button, and the button is busy meanwhile", async () => {
  const api = fakeApi();
  let fail!: () => void;
  const fetch = ((url: string, init?: RequestInit) =>
    init?.method === "PUT"
      ? new Promise<Response>((r) => {
          fail = () => r(new Response(null, { status: 500 }));
        })
      : api.fetch(url, init)) as typeof globalThis.fetch;
  render(<ObsSettings base="http://127.0.0.1:4848" fetch={fetch} />);
  await settle();
  const save = screen.getByRole("button", { name: "Save URL" }) as HTMLButtonElement;
  fireEvent.click(save);
  expect(save.disabled).toBe(true);
  expect(save.getAttribute("aria-busy")).toBe("true");
  fail();
  await settle();
  expect(save.disabled).toBe(false);
  expect(screen.getByText(i18n.t("obsSettings.error"))).toBeTruthy();
});

test("a failed first load shows a skeleton, then the alert, which clears once a reload works", async () => {
  const api = fakeApi();
  let down = true;
  const fetch = ((url: string, init?: RequestInit) =>
    down && (init?.method ?? "GET") === "GET"
      ? Promise.resolve(new Response(null, { status: 503 }))
      : api.fetch(url, init)) as typeof globalThis.fetch;
  render(<ObsSettings base="http://127.0.0.1:4848" fetch={fetch} />);
  expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
  await settle();
  expect(screen.getByRole("alert").textContent).toBe(i18n.t("obsSettings.error"));
  down = false;
  fireEvent.click(screen.getByRole("button", { name: "Save URL" }));
  await settle();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a widget's OBS URLs, for the main and the vertical canvas, are copied on loopback (#262)", async () => {
  await i18n.changeLanguage("en");
  const copied: string[] = [];
  stubClipboard({ writeText: async (text: string) => void copied.push(text) });
  render(<WidgetObsUrls instanceId="chat-1" base="http://192.168.1.20:4848" />);
  const main = "http://127.0.0.1:4848/?widget=chat-1&transparent=1";
  expect(screen.getByText(main)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Copy URL for OBS" }));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Copy URL for a vertical canvas" }));
  await settle();
  expect(copied).toEqual([main, `${main}&canvas=v`]);
});

test("a widget's OBS URL carries the UI language when it is not English (#262)", async () => {
  await i18n.changeLanguage("es");
  render(<WidgetObsUrls instanceId="chat-1" base="http://127.0.0.1:4848" />);
  expect(
    screen.getByText("http://127.0.0.1:4848/?widget=chat-1&transparent=1&lang=es"),
  ).toBeTruthy();
});
