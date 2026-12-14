// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { createWidgetRegistry, defineWidget } from "@hypedesk/widget-sdk";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { z } from "zod";
import { Onboarding } from "../../../src/app/onboarding/Onboarding.tsx";
import type { Layout } from "../../../src/features/panel/layouts/layout.ts";
import { i18n } from "../../../src/lib/i18n.ts";
import { fakeThemes } from "../../support/fake-themes.ts";
import { settle } from "../../support/helpers.ts";

function fakeApi(streamerbot = "auth_required") {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const method = init?.method ?? "GET";
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path === "/api/streamerbot/bridge/check")
      return Response.json({
        installed: false,
        status: { code: "streamerbot.noBridge", params: { action: "HypeDesk Bridge" } },
      });
    if (method !== "GET") return new Response(null, { status: 204 });
    if (path === "/api/detect")
      return Response.json({
        streamerbot: { status: streamerbot, url: "ws://127.0.0.1:8080/" },
        tikfinity: { status: "not_found", url: "ws://127.0.0.1:21213/" },
      });
    return Response.json({
      secrets: { persistent: true, status: { "streamerbot.password": "not set" } },
      startup: {
        available: ["twitch:streamerbot", "kick:streamerbot", "tiktok:tikfinity"],
        enabled: ["twitch:streamerbot"],
      },
    });
  };
  return { calls, fetch: fetch as typeof globalThis.fetch };
}

function registry() {
  const widgets = createWidgetRegistry();
  for (const [id, name] of [
    ["core.chat", "Chat"],
    ["core.send-message", "Send message"],
    ["core.activity-feed", "Activity feed"],
    ["core.top-gifters", "Top gifters"],
  ] as const)
    widgets.register(
      defineWidget({
        id,
        name,
        description: `${name} description`,
        icon: "",
        category: "chat",
        settingsSchema: z.object({}),
        defaultSettings: {},
        component: () => null,
      }),
    );
  return widgets;
}

const next = async () => {
  fireEvent.click(screen.getByRole("button", { name: /^Next/ }));
  await settle(); // the button is disabled until its action ends
};

async function setup(streamerbot?: string) {
  const api = fakeApi(streamerbot);
  const onFinish = vi.fn<(layout: Layout | null, preset?: string) => void>();
  const onSkip = vi.fn();
  render(
    <Onboarding
      registry={registry()}
      themes={fakeThemes().themes}
      base="http://127.0.0.1:4848"
      fetch={api.fetch}
      onFinish={onFinish}
      onSkip={onSkip}
    />,
  );
  await settle();
  return { api, onFinish, onSkip };
}

test("is a full-screen dialog that starts on Welcome and can be skipped", async () => {
  const { api, onSkip } = await setup();
  expect(screen.getByRole("dialog", { name: "Initial setup" })).toBeTruthy();
  expect(screen.getByText("Step 1 of 8")).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Welcome to HypeDesk" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Skip setup" }));
  await settle();
  expect(api.calls).toContainEqual({
    method: "PUT",
    path: "/api/onboarding",
    body: { done: true },
  });
  expect(onSkip).toHaveBeenCalled();
});

test("Welcome offers the language picker and switches the wizard right away", async () => {
  await setup();
  fireEvent.change(screen.getByRole("combobox", { name: "Language" }), {
    target: { value: "es" },
  });
  expect(screen.getByRole("heading", { name: "Te damos la bienvenida a HypeDesk" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /^Siguiente/ }));
  await settle(); // the button is disabled until its action ends
  fireEvent.click(screen.getByRole("button", { name: /^Siguiente/ }));
  await settle();
  expect(
    screen.getByRole("link", { name: /Guía de configuración/ }).getAttribute("href"),
  ).toContain("docs/setup.es.md");
  await i18n.changeLanguage("en");
});

test("a missing source links to its download and the setup guide", async () => {
  await setup();
  await next();
  await next();
  await settle();
  expect(
    screen.getByRole("link", { name: "Download TikFinity Desktop" }).getAttribute("href"),
  ).toBe("https://tikfinity.zerody.one");
  expect(screen.getByRole("link", { name: /setup guide/ }).getAttribute("href")).toContain(
    "docs/setup.md",
  );
});

test("walks every step: platforms pick sources, Streamer.bot asks for its password", async () => {
  const { api, onFinish } = await setup();
  await next();
  // Platforms start from the sources already enabled.
  const twitch = screen.getByRole("checkbox", { name: /Twitch/ }) as HTMLInputElement;
  expect(twitch.checked).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: /Kick/ }));
  await next();
  await settle();
  expect(screen.getByText("Found · password required")).toBeTruthy();
  expect(screen.getByText("Not found")).toBeTruthy();
  // The HypeDesk Bridge pack (#191): copy / download and its live status.
  expect(screen.getByRole("button", { name: "Copy import string" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Download .sb" })).toBeTruthy();
  expect(screen.getByText(/Import the/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Streamer.bot WebSocket password"), {
    target: { value: "hunter2" },
  });
  const save = screen.getByRole("button", { name: "Save password" }) as HTMLButtonElement;
  fireEvent.click(save);
  expect(save.disabled).toBe(true);
  expect(save.getAttribute("aria-busy")).toBe("true");
  await settle();
  expect(api.calls).toContainEqual({
    method: "PUT",
    path: "/api/secrets/streamerbot.password",
    body: { value: "hunter2" },
  });
  await next();
  await settle();
  expect(api.calls).toContainEqual({
    method: "PUT",
    path: "/api/config/startup",
    body: { enabled: ["twitch:streamerbot", "kick:streamerbot"] },
  });

  // Starting point → Widgets: Compact OBS dock checks its three widgets.
  fireEvent.click(screen.getByRole("radio", { name: /Compact OBS dock/ }));
  await next();
  const checked = () =>
    screen
      .getAllByRole("checkbox")
      .filter((c) => (c as HTMLInputElement).checked)
      .map((c) => c.getAttribute("name"));
  expect(checked()).toEqual(["core.chat", "core.send-message", "core.activity-feed"]);
  fireEvent.click(screen.getByRole("checkbox", { name: /Top gifters/ }));
  expect(screen.getByText("4 widgets selected")).toBeTruthy();
  await next(); // Arrangement
  await next(); // Theme
  expect(screen.getByRole("heading", { name: "Pick a theme" })).toBeTruthy();
  await next(); // Done
  fireEvent.click(screen.getByRole("button", { name: "Open my dashboard" }));
  await settle();
  const layout = onFinish.mock.calls[0]?.[0];
  expect(layout?.name).toBe("Compact OBS dock");
  expect(onFinish.mock.calls[0]?.[1]).toBe("dock"); // the manager can reset it to the preset (#383)
  expect(Object.values(layout?.widgets ?? {}).map((w) => w.widget)).toContain("core.top-gifters");
  expect(api.calls).toContainEqual({
    method: "PUT",
    path: "/api/onboarding",
    body: { done: true },
  });
});

test("Blank needs at least one widget", async () => {
  await setup("detected");
  await next();
  await next();
  await settle();
  await next();
  await settle();
  fireEvent.click(screen.getByRole("radio", { name: /Blank/ }));
  await next();
  const button = screen.getByRole("button", { name: /^Next/ }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: /Unified chat/ }));
  expect(button.disabled).toBe(false);
});

test("the app opens the wizard on first launch only, and Settings runs it again", async () => {
  const { App } = await import("../../../src/app/App.tsx");
  const { fakeCore } = await import("../../support/fake-core.ts");
  const original = globalThis.fetch;
  let done = false;
  globalThis.fetch = (async (url: string) =>
    new URL(url).pathname === "/api/onboarding"
      ? Response.json({ done })
      : new Promise<Response>(() => {})) as typeof fetch;
  try {
    const view = render(
      <App host={fakeCore().host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />,
    );
    await settle();
    expect(screen.getByRole("dialog", { name: "Initial setup" })).toBeTruthy();
    view.unmount();

    done = true;
    render(
      <App host={fakeCore().host} coreAddress="127.0.0.1:4848" themes={fakeThemes().themes} />,
    );
    await settle();
    expect(screen.queryByRole("dialog", { name: "Initial setup" })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Settings" }));
    fireEvent.click(screen.getByRole("link", { name: "Initial setup" }));
    fireEvent.click(screen.getByRole("button", { name: "Run the setup again" }));
    expect(screen.getByRole("dialog", { name: "Initial setup" })).toBeTruthy();
  } finally {
    globalThis.fetch = original;
  }
});

test("a failed save of the sources keeps the wizard on Sources and says so", async () => {
  const api = fakeApi();
  const fetch = ((url: string, init?: RequestInit) =>
    new URL(url).pathname === "/api/config/startup"
      ? Promise.resolve(new Response(null, { status: 500 }))
      : api.fetch(url, init)) as typeof globalThis.fetch;
  render(
    <Onboarding
      registry={registry()}
      themes={fakeThemes().themes}
      base="http://127.0.0.1:4848"
      fetch={fetch}
      onFinish={vi.fn()}
      onSkip={vi.fn()}
    />,
  );
  await settle();
  await next(); // Welcome → Platforms
  await next(); // Platforms → Sources
  const step = screen.getByText(/^Step \d of 8$/).textContent;
  await next(); // the PUT fails
  expect(screen.getByText(/^Step \d of 8$/).textContent).toBe(step);
  expect(screen.getByRole("alert").textContent).toBe(i18n.t("sourceSettings.error"));
});
