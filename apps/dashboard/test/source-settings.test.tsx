// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import "../src/i18n.ts";
import { SourceSettings } from "../src/SourceSettings.tsx";

afterEach(() => document.body.replaceChildren());

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

function fakeApi() {
  const state = {
    password: "not set",
    enabled: ["twitch:streamerbot"],
    calls: [] as { method: string; path: string; body?: unknown }[],
  };
  const fetch = async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    state.calls.push({ method, path, body });
    if (path === "/api/secrets/streamerbot.password") state.password = "set";
    if (path === "/api/config/startup") state.enabled = body.enabled;
    if (path === "/api/streamerbot/bridge/check")
      return Response.json({
        installed: true,
        status: { code: "streamerbot.bridgeInstalled", params: { action: "HypeDesk Bridge" } },
      });
    if (method !== "GET") return new Response(null, { status: 204 });
    return new Response(
      JSON.stringify({
        secrets: { persistent: true, status: { "streamerbot.password": state.password } },
        startup: { available: ["twitch:streamerbot", "kick:streamerbot"], enabled: state.enabled },
      }),
    );
  };
  return { state, fetch: fetch as typeof globalThis.fetch };
}

test("shows the password status, saves it write-only and toggles sources", async () => {
  const api = fakeApi();
  render(<SourceSettings base="http://127.0.0.1:4848" fetch={api.fetch} />);
  await settle();
  expect(screen.getByText("Not set")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("is installed");
  expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
  const twitch = screen.getByRole("checkbox", { name: /Twitch/ }) as HTMLInputElement;
  const kick = screen.getByRole("checkbox", { name: /Kick/ }) as HTMLInputElement;
  expect([twitch.checked, kick.checked]).toEqual([true, false]);

  fireEvent.change(screen.getByLabelText("Streamer.bot password"), {
    target: { value: "hunter2" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await settle();
  expect(api.state.calls).toContainEqual({
    method: "PUT",
    path: "/api/secrets/streamerbot.password",
    body: { value: "hunter2" },
  });
  expect(screen.getByText("Set")).toBeTruthy();
  expect((screen.getByLabelText("Streamer.bot password") as HTMLInputElement).value).toBe("");

  fireEvent.click(kick);
  await settle();
  expect(api.state.enabled).toEqual(["twitch:streamerbot", "kick:streamerbot"]);
  expect((screen.getByRole("checkbox", { name: /Kick/ }) as HTMLInputElement).checked).toBe(true);
});
