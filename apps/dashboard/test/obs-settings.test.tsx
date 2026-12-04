// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import "../src/i18n.ts";
import { ObsSettings } from "../src/ObsSettings.tsx";

afterEach(() => document.body.replaceChildren());

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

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
  expect(screen.getByRole("status").textContent).toBe(text);
  expect(api.state.calls).toContainEqual({
    method: "POST",
    path: "/api/golive/obs/test",
    body: { url: "ws://127.0.0.1:4455" },
  });
});
