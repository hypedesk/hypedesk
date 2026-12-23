// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { WidgetHostProvider } from "@hypedesk/widget-sdk";
import { fakeHost } from "@hypedesk/widget-sdk/testing";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { obs } from "../../../../src/features/panel/widgets/obs/index.tsx";
import { setLanguage } from "../../../../src/lib/i18n.ts";

const connected = {
  status: "connected",
  scenes: ["Gameplay", "BRB"],
  currentScene: "Gameplay",
  streaming: true,
  recording: false,
  stats: {
    cpu: 12.345,
    fps: 59.94,
    renderSkipped: 3,
    renderTotal: 1000,
    encodingSkipped: 4,
    encodingTotal: 2000,
    dropped: 30,
    droppedTotal: 3000,
    bitrateKbps: 6000,
  },
  markers: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Mocked /api/obs: `routes["GET /"]` etc. return JSON (or a Response). */
function mockApi(routes: Record<string, unknown>) {
  const calls: { route: string; body?: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const route = `${init?.method ?? "GET"} ${url.replace(/^\/api\/obs/, "") || "/"}`;
    calls.push({ route, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    const reply = await (typeof routes[route] === "function"
      ? (routes[route] as () => unknown)()
      : routes[route]);
    if (reply instanceof Response) return reply;
    return reply === undefined ? new Response(null, { status: 204 }) : Response.json(reply);
  });
  vi.stubGlobal("fetch", fetch);
  return calls;
}

function setup() {
  const Widget = obs.component;
  render(
    <WidgetHostProvider host={fakeHost().host}>
      <Widget instanceId="obs-1" settings={{}} setSettings={() => {}} />
    </WidgetHostProvider>,
  );
}

test("skeleton, then scenes with the current one, stream/record status and stats", async () => {
  mockApi({ "GET /": connected });
  setup();
  expect(screen.getByLabelText("Loading…")).toBeTruthy();
  const current = await screen.findByRole("button", { name: "Gameplay" });
  expect(current.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "BRB" }).getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByText("Streaming")).toBeTruthy();
  expect(screen.getByText("Not recording")).toBeTruthy();
  const stats = screen.getByRole("list", { name: "OBS stats" });
  expect(within(stats).getByText("12.3 %")).toBeTruthy();
  expect(within(stats).getByText("59.9")).toBeTruthy();
  expect(within(stats).getByText("30 (1.0 %)")).toBeTruthy();
  expect(within(stats).getByText("6000 kb/s")).toBeTruthy();
});

test("the stats use the UI language's decimal separator (#517)", async () => {
  mockApi({ "GET /": connected });
  act(() => setLanguage("es"));
  try {
    setup();
    expect(await screen.findByText("12,3 %")).toBeTruthy();
    expect(screen.getByText("59,9")).toBeTruthy();
    expect(screen.getByText("30 (1,0 %)")).toBeTruthy();
  } finally {
    act(() => setLanguage("en"));
  }
});

test("click a scene to switch, then the state is read again", async () => {
  const calls = mockApi({ "GET /": connected });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "BRB" }));
  await waitFor(() =>
    expect(calls).toContainEqual({ route: "POST /scene", body: { scene: "BRB" } }),
  );
  await waitFor(() => expect(calls.filter((c) => c.route === "GET /")).toHaveLength(2));
});

test("a failed switch shows the translated reason", async () => {
  mockApi({
    "GET /": connected,
    "POST /scene": Response.json(
      {
        error: "obs.requestFailed",
        params: { request: "SetCurrentProgramScene", code: 600, comment: "No source" },
      },
      { status: 502 },
    ),
  });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "BRB" }));
  expect((await screen.findByRole("alert")).textContent).toContain("SetCurrentProgramScene");
});

test("not connected: the reason, a reconnect button, and no scene controls", async () => {
  const calls = mockApi({
    "GET /": {
      status: "error",
      detail: { code: "source.wrongPassword", params: { service: "OBS" } },
      markers: [],
    },
  });
  setup();
  expect(await screen.findByText(/rejected the WebSocket password/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Gameplay" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Reconnect OBS" }));
  await waitFor(() => expect(calls.map((c) => c.route)).toContain("POST /reconnect"));
});

test("clip marker with a note, listed in the widget", async () => {
  let markers: unknown[] = [];
  const calls = mockApi({
    "GET /": () => ({ ...connected, recording: true, markers }),
    "POST /markers": () => {
      markers = [
        { id: "m1", at: Date.now(), note: "great clip", timecode: "00:01:02.500", chapter: true },
      ];
      return markers[0];
    },
  });
  setup();
  fireEvent.change(await screen.findByRole("textbox", { name: "Marker note" }), {
    target: { value: "great clip" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add marker" }));
  await waitFor(() =>
    expect(calls).toContainEqual({ route: "POST /markers", body: { note: "great clip" } }),
  );
  const list = await screen.findByRole("list", { name: "Markers" });
  expect(within(list).getByText("great clip")).toBeTruthy();
  expect(within(list).getByText(/00:01:02/)).toBeTruthy();
  expect(within(list).getByText("Chapter")).toBeTruthy();
});

test("refreshes every few seconds", async () => {
  vi.useFakeTimers();
  const calls = mockApi({ "GET /": connected });
  setup();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(4100);
  });
  expect(calls.filter((c) => c.route === "GET /").length).toBeGreaterThanOrEqual(3);
});

test("a good poll clears an earlier poll failure, but not an action's (#513)", async () => {
  vi.useFakeTimers();
  let up = false;
  mockApi({
    "GET /": () => (up ? connected : Response.json({ error: "x" }, { status: 502 })),
    "POST /scene": Response.json(
      { error: "obs.requestFailed", params: { request: "SetCurrentProgramScene" } },
      { status: 502 },
    ),
  });
  setup();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(screen.getByRole("alert")).toBeTruthy();
  up = true;
  await act(async () => {
    await vi.advanceTimersByTimeAsync(4100);
  });
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "BRB" }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(screen.getByRole("alert").textContent).toContain("SetCurrentProgramScene");
  await act(async () => {
    await vi.advanceTimersByTimeAsync(4100);
  });
  expect(screen.getByRole("alert")).toBeTruthy();
});
