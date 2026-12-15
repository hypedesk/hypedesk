// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { type SourceState, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { fakeHost } from "@hypedesk/widget-sdk/testing";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { StreamInfoSettings } from "../../../src/features/stream/StreamInfoSettings.tsx";
import { i18n } from "../../../src/lib/i18n.ts";
import { settle, withCore } from "../../support/helpers.ts";

function fakeApi({ failWrites = false } = {}) {
  const state = {
    info: {
      game: "Celeste",
      title: "Any%",
      mainPlatform: "twitch",
      platforms: { twitch: { category: "Celeste", title: "Any%", updatedAt: 1 } },
    } as Record<string, unknown>,
    calls: [] as { method: string; path: string; body?: unknown }[],
  };
  const fetch = async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    state.calls.push({ method, path, body });
    if (method === "GET") return Response.json(state.info);
    if (path.endsWith("/apply"))
      return Response.json({
        results: body.platforms.map((platform: string) => ({ platform, ok: true })),
      });
    if (failWrites) return Response.json({ error: "invalid_body" }, { status: 400 });
    if (path.endsWith("/main")) state.info.mainPlatform = body.platform;
    if (path.endsWith("/override")) state.info.override = method === "PUT" ? body : undefined;
    return new Response(null, { status: 204 });
  };
  return { state, fetch: fetch as typeof globalThis.fetch };
}

function mount(api: ReturnType<typeof fakeApi>) {
  const fake = fakeHost();
  fake.sources.set([
    {
      id: "twitch:streamerbot",
      platform: "twitch",
      kind: "streamerbot",
      status: "connected",
      capabilities: { updateStreamInfo: true },
    } as SourceState,
  ]);
  return render(
    <WidgetHostProvider host={fake.host}>
      <StreamInfoSettings />
    </WidgetHostProvider>,
    withCore(api.fetch, "http://127.0.0.1:4848"),
  );
}

afterEach(async () => {
  await i18n.changeLanguage("en");
});

test("shows the resolved game and title and each platform's values", async () => {
  mount(fakeApi());
  await settle();
  expect(screen.getByText(/Now showing/).textContent).toContain("Celeste");
  expect(screen.getByText(/Now showing/).textContent).toContain("Any%");
  expect((screen.getByLabelText("Main platform") as HTMLSelectElement).value).toBe("twitch");
});

test("saves the main platform", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.change(screen.getByLabelText("Main platform"), { target: { value: "tiktok" } });
  fireEvent.click(screen.getByRole("button", { name: "Save main platform" }));
  await settle();
  expect(api.state.calls).toContainEqual({
    method: "PUT",
    path: "/api/stream-info/main",
    body: { platform: "tiktok" },
  });
  expect(screen.getByText("Done ✓")).toBeTruthy();
});

test("sets and clears the manual override", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.change(screen.getByLabelText("Game"), { target: { value: "Hades" } });
  fireEvent.click(screen.getByRole("button", { name: "Save override" }));
  await settle();
  expect(api.state.calls).toContainEqual({
    method: "PUT",
    path: "/api/stream-info/override",
    body: { game: "Hades" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Clear override" }));
  await settle();
  expect(api.state.calls).toContainEqual(
    expect.objectContaining({ method: "DELETE", path: "/api/stream-info/override" }),
  );
  expect((screen.getByLabelText("Game") as HTMLInputElement).value).toBe("");
});

test("a refused save shows the translated error", async () => {
  await i18n.changeLanguage("es");
  mount(fakeApi({ failWrites: true }));
  await settle();
  fireEvent.change(screen.getByLabelText("Juego"), { target: { value: "Hades" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar ajuste manual" }));
  await settle();
  expect(screen.getByText("No se pudo guardar. ¿Está corriendo el core?")).toBeTruthy();
});

test("offers the same apply action as the Stream info widget (#60)", async () => {
  const api = fakeApi();
  mount(api);
  await settle();
  fireEvent.change(screen.getByLabelText("Category"), { target: { value: "Hades" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  await settle();
  expect(api.state.calls).toContainEqual({
    method: "POST",
    path: "/api/stream-info/apply",
    body: { platforms: ["twitch"], category: "Hades" },
  });
  expect(screen.getByText("Updated on Twitch.")).toBeTruthy();
});
