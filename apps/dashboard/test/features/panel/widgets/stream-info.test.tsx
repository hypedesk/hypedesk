// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { type SourceState, WidgetHostProvider } from "@hypedesk/widget-sdk";
import { fakeHost } from "@hypedesk/widget-sdk/testing";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import "../../../../src/lib/i18n.ts";
import {
  StreamInfoContext,
  streamInfo,
} from "../../../../src/features/panel/widgets/stream-info/index.tsx";
import { CoreApiContext } from "../../../../src/lib/core-api.tsx";
import { fakeCore } from "../../../support/fake-core.ts";
import { settle, withCore } from "../../../support/helpers.ts";

const outdated = { code: "streamerbot.bridgeOutdated", params: { action: "HypeDesk Bridge" } };

const source = (
  platform: SourceState["platform"],
  updateStreamInfo: boolean,
  unsupported?: SourceState["unsupported"],
): SourceState =>
  ({
    id: `${platform}:streamerbot`,
    platform,
    kind: "streamerbot",
    status: "connected",
    capabilities: { updateStreamInfo },
    ...(unsupported ? { unsupported } : {}),
  }) as SourceState;

type Reply = () => Response;

function setup(sources: SourceState[], apply: Reply = () => Response.json({ results: [] })) {
  const calls: { path: string; body?: unknown }[] = [];
  let release: () => void = () => {};
  const fetch = async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    calls.push({ path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (path === "/api/stream-info")
      return Response.json({
        mainPlatform: "twitch",
        platforms: { twitch: { category: "Celeste", title: "Any%", updatedAt: 1 } },
      });
    await new Promise<void>((r) => {
      release = r;
    });
    return apply();
  };
  const fake = fakeHost();
  fake.sources.set(sources);
  const Widget = streamInfo.component;
  render(
    <CoreApiContext
      value={{ base: "http://127.0.0.1:4848", fetch: fetch as typeof globalThis.fetch }}
    >
      <WidgetHostProvider host={fake.host}>
        <Widget instanceId="si-1" settings={{}} setSettings={() => {}} />
      </WidgetHostProvider>
    </CoreApiContext>,
  );
  const box = (name: string) => screen.getByRole("checkbox", { name }) as HTMLInputElement;
  const field = (name: string) => screen.getByRole("textbox", { name }) as HTMLInputElement;
  const button = () => screen.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
  return { calls, box, field, button, release: () => release() };
}

test("shows a skeleton, then each platform's current category and title", async () => {
  setup([source("twitch", true)]);
  expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
  await settle();
  expect(screen.getByText(/Celeste · Any%/)).toBeTruthy();
});

test("follows the core's streamInfo frames, also when the first read failed (#517)", async () => {
  const core = fakeCore();
  const Widget = streamInfo.component;
  render(
    <StreamInfoContext value={core.host.streamInfo}>
      <WidgetHostProvider host={core.host}>
        <Widget instanceId="si-1" settings={{}} setSettings={() => {}} />
      </WidgetHostProvider>
    </StreamInfoContext>,
    withCore(async () => new Response(null, { status: 500 })),
  );
  await settle();
  expect(screen.getByRole("alert")).toBeTruthy();
  core.frame("streamInfo", { platforms: { twitch: { category: "Celeste", title: "Any%" } } });
  expect(screen.getByText(/Celeste · Any%/)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  core.frame("streamInfo", { platforms: { twitch: { category: "Celeste", title: "100%" } } });
  expect(screen.getByText(/Celeste · 100%/)).toBeTruthy();
});

test("checks the platforms that can update; the others are disabled with the reason", async () => {
  const { box } = setup([
    source("twitch", true),
    source("kick", false, { updateStreamInfo: outdated }),
    source("donations", false),
  ]);
  await settle();
  expect(box("Twitch").checked).toBe(true);
  expect(box("Kick").disabled).toBe(true);
  expect(box("Kick").title).toMatch(/outdated: import it again/);
  expect(screen.queryByRole("checkbox", { name: "Donations" })).toBeNull();
});

test("Apply is pending, then shows each platform's result", async () => {
  const { field, button, calls, release } = setup(
    [source("twitch", true), source("kick", true)],
    () =>
      Response.json({
        results: [
          { platform: "twitch", ok: true },
          {
            platform: "kick",
            ok: false,
            error: {
              code: "streamerbot.actionRefused",
              params: { platform: "kick", op: "setTitle" },
            },
          },
        ],
      }),
  );
  await settle();
  expect(button().disabled).toBe(true);
  fireEvent.change(field("Title"), { target: { value: " New run " } });
  fireEvent.click(button());
  await settle();
  expect(button().getAttribute("aria-busy")).toBe("true");
  release();
  await settle();
  expect(calls).toContainEqual({
    path: "/api/stream-info/apply",
    body: { platforms: ["twitch", "kick"], title: "New run" },
  });
  expect(screen.getByText("Updated on Twitch.")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe("Kick: kick refused the setTitle.");
  expect(screen.getByText("Not applied everywhere")).toBeTruthy();
  // The current values are read again.
  expect(calls.filter((c) => c.path === "/api/stream-info")).toHaveLength(2);
});

test("a refused request shows the translated error", async () => {
  const { field, button, release } = setup([source("twitch", true)], () =>
    Response.json({ error: "streaminfo.rateLimited", params: { seconds: 4 } }, { status: 429 }),
  );
  await settle();
  fireEvent.change(field("Category"), { target: { value: "Hades" } });
  fireEvent.click(button());
  await settle();
  release();
  await settle();
  expect(screen.getByText("Wait 4 s before applying the stream info again.")).toBeTruthy();
});

test("with no platform that can update, the form is disabled with the reason", async () => {
  const { field, button } = setup([source("twitch", false, { updateStreamInfo: outdated })]);
  await settle();
  expect(field("Title").disabled).toBe(true);
  expect(field("Category").disabled).toBe(true);
  expect(button().disabled).toBe(true);
  expect(screen.getAllByText(/outdated: import it again/).length).toBeGreaterThan(0);
});

test("with no sources at all, it says what to connect", async () => {
  setup([]);
  await settle();
  expect(screen.getByText(/Connect Twitch or Kick through Streamer.bot/)).toBeTruthy();
});
