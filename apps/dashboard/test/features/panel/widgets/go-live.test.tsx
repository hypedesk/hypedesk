// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { WidgetHostProvider } from "@hypedesk/widget-sdk";
import { fakeHost } from "@hypedesk/widget-sdk/testing";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../../../../src/lib/i18n.ts";
import { goLive } from "../../../../src/features/panel/widgets/go-live/index.tsx";

const KEY = "live_0123456789abcdefSECRETKEY";
const idle = {
  enabled: true,
  access: { access: "approved", user: "streamer" },
  targets: [
    { id: "aitum-vertical", label: "Aitum Vertical" },
    { id: "obs-main", label: "OBS main output" },
    { id: "clipboard", label: "Copy server and key" },
  ],
  lastTarget: null,
  preset: { title: "Saved title", category: { id: "42", name: "Chess" } },
  session: null,
  orphan: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** Mocked /api/golive: `routes["GET /status"]` etc. return JSON (or a Response). */
function mockApi(routes: Record<string, unknown>) {
  const calls: { route: string; body?: unknown }[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace(/^\/api\/golive/, "").replace(/\?.*$/, "");
    const route = `${init?.method ?? "GET"} ${path}`;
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
  const Widget = goLive.component;
  render(
    <WidgetHostProvider host={fakeHost().host}>
      <Widget instanceId="go-live-1" settings={{}} setSettings={() => {}} />
    </WidgetHostProvider>,
  );
}

test("hidden behind enable, with the unofficial API warning", async () => {
  const calls = mockApi({ "GET /status": { enabled: false } });
  setup();
  expect(await screen.findByText(/unofficial Streamlabs API/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Go live" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Enable" }));
  await waitFor(() => expect(calls.map((c) => c.route)).toContain("POST /enable"));
});

test("form pre-filled with the preset; Go live sends title, category, save, target", async () => {
  const calls = mockApi({
    "GET /status": idle,
    "GET /categories": [{ id: "7", name: "Just Chatting" }],
  });
  setup();
  expect(await screen.findByText(/Approved/)).toBeTruthy();
  const target = screen.getByRole("combobox", { name: "Stream from" }) as HTMLSelectElement;
  expect(target.selectedOptions[0]?.textContent).toBe("Automatic (best available)");
  fireEvent.change(target, { target: { value: "aitum-vertical" } });
  const title = screen.getByRole("textbox", { name: "Title" }) as HTMLInputElement;
  expect(title.value).toBe("Saved title");
  const category = screen.getByRole("combobox", { name: "Category" }) as HTMLSelectElement;
  expect(category.selectedOptions[0]?.textContent).toBe("Chess");

  fireEvent.change(screen.getByRole("searchbox", { name: "Search categories" }), {
    target: { value: "chat" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  await screen.findByRole("option", { name: "Just Chatting" });
  fireEvent.change(category, { target: { value: "7" } });
  fireEvent.change(title, { target: { value: "Tonight" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Save for the next lives" }));
  fireEvent.click(screen.getByRole("button", { name: "Go live" }));
  await waitFor(() =>
    expect(calls.find((c) => c.route === "POST /start")?.body).toEqual({
      title: "Tonight",
      category: { id: "7", name: "Just Chatting" },
      save: true,
      target: "aitum-vertical",
    }),
  );
});

test("access other than approved disables Go live and offers Load from PC", async () => {
  const calls = mockApi({ "GET /status": { ...idle, access: { access: "no_token" } } });
  setup();
  expect(await screen.findByText(/No Streamlabs token/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "Go live" }) as HTMLButtonElement).disabled).toBe(
    true,
  );
  fireEvent.click(screen.getByRole("button", { name: "Load token from this PC" }));
  await waitFor(() => expect(calls.map((c) => c.route)).toContain("POST /token/load-from-pc"));
});

test("start errors are translated from their code", async () => {
  mockApi({
    "GET /status": idle,
    "POST /start": Response.json({ error: "aitum.streaming" }, { status: 409 }),
  });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Go live" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Aitum Vertical is already streaming: not touching its TikTok output.",
  );
});

test("the access detail and the last end error are translated from their codes", async () => {
  mockApi({
    "GET /status": {
      ...idle,
      access: {
        access: "error",
        detail: { code: "streamlabs.httpError", params: { status: 503, body: "busy" } },
      },
      ended: {
        reason: "manual",
        restored: false,
        error: { code: "obs.notKeptPrevious" },
      },
    },
  });
  setup();
  expect(await screen.findByText(/Streamlabs replied 503: busy/)).toBeTruthy();
  expect(
    screen.getByText(
      /The target could not be restored\. OBS did not keep the previous stream settings\./,
    ),
  ).toBeTruthy();
});

test("a first load that fails is tried again, and its error goes away (#517)", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let down = true;
  mockApi({
    "GET /status": () => (down ? new Response(null, { status: 500 }) : idle),
  });
  setup();
  expect(await screen.findByRole("alert")).toBeTruthy();
  down = false;
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(screen.getByRole("button", { name: "Go live" })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  // The first load that works pre-fills the form.
  expect(screen.getByRole("textbox", { name: "Title" })).toHaveProperty("value", "Saved title");
});

test("while live, a failed poll shows its error until the next one works (#517)", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let down = false;
  const session = {
    target: { id: "obs-main", label: "OBS main output" },
    startedAt: Date.now(),
    streaming: true,
  };
  mockApi({
    "GET /status": () => (down ? new Response(null, { status: 500 }) : { ...idle, session }),
  });
  setup();
  await screen.findByRole("button", { name: "End TikTok LIVE" });
  down = true;
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(screen.getByRole("alert")).toBeTruthy();
  down = false;
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("live: target, elapsed time, start hint and End TikTok LIVE", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const startedAt = Date.now() - 65_000;
  const calls = mockApi({
    "GET /status": {
      ...idle,
      session: {
        target: { id: "aitum-vertical", label: 'Aitum Vertical "TikTok"' },
        startedAt,
        streaming: false,
      },
    },
  });
  setup();
  expect(await screen.findByText(/Start your stream in Aitum Vertical "TikTok"/)).toBeTruthy();
  expect(screen.getByText("00:01:05")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "End TikTok LIVE" }));
  await waitFor(() => expect(calls.map((c) => c.route)).toContain("POST /end"));
});

test("ended by the stream stopping: says so and that the target was restored", async () => {
  mockApi({
    "GET /status": { ...idle, ended: { at: 1, reason: "stream_stopped", restored: true } },
  });
  setup();
  expect(await screen.findByText(/stream stopped.*restored/i)).toBeTruthy();
});

test("a pending restore is a status, followed until the target is restored (#514)", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  let pending = true;
  mockApi({
    "GET /status": () => ({
      ...idle,
      ended: pending
        ? { at: 1, reason: "manual", restored: false, restorePending: true }
        : { at: 1, reason: "manual", restored: true },
    }),
  });
  setup();
  const text = await screen.findByText(
    /HypeDesk restores them as soon as OBS is open and not streaming/,
  );
  expect(text.getAttribute("role")).toBe("status");
  pending = false;
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(text.textContent).toContain("The target was restored.");
});

test("a restore left by a crash says so and can be given up, after asking (#533)", async () => {
  const confirm = vi.fn(() => true);
  vi.stubGlobal("confirm", confirm);
  const calls = mockApi({
    "GET /status": {
      ...idle,
      ended: { at: 1, reason: "interrupted", restored: false, restorePending: true },
    },
  });
  setup();
  expect(await screen.findByText(/HypeDesk closed during your last TikTok LIVE/)).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Do not restore" })));
  expect(confirm).toHaveBeenCalledOnce();
  expect(calls.map((c) => c.route)).toContain("POST /restore/discard");
});

test("clipboard target: copy panel with the key masked until Show", async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  mockApi({
    "GET /status": {
      ...idle,
      session: { target: { id: "clipboard", label: "Clipboard" }, startedAt: Date.now() },
    },
    "GET /copy": { server: "rtmp://push.example.test/live/", key: KEY },
  });
  setup();
  expect(await screen.findByText("rtmp://push.example.test/live/")).toBeTruthy();
  expect(document.body.textContent).not.toContain(KEY);
  expect(screen.getByText("live…(30 chars)")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Copy key" }));
  expect(writeText).toHaveBeenCalledWith(KEY);
  fireEvent.click(screen.getByRole("button", { name: "Show" }));
  expect(screen.getByText(KEY)).toBeTruthy();
});

test("an open session after a restart is offered for ending", async () => {
  const calls = mockApi({ "GET /status": { ...idle, orphan: true } });
  setup();
  expect(await screen.findByText(/still open/)).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "End TikTok LIVE" })));
  expect(calls.map((c) => c.route)).toContain("POST /end");
});

async function searchFor(q: string) {
  fireEvent.change(await screen.findByRole("searchbox", { name: "Search categories" }), {
    target: { value: q },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
}

test("a search with results selects the first one; Search is disabled while it runs", async () => {
  let reply: (v: Response) => void = () => {};
  mockApi({
    "GET /status": idle,
    "GET /categories": () => new Promise<Response>((r) => (reply = r)),
  });
  setup();
  await searchFor("fort");
  const button = screen.getByRole("button", { name: "Search" }) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(true));
  await act(async () =>
    reply(
      Response.json([
        { id: "9", name: "Fortnite" },
        { id: "10", name: "Fortune" },
      ]),
    ),
  );
  const category = screen.getByRole("combobox", { name: "Category" }) as HTMLSelectElement;
  await waitFor(() => expect(category.selectedOptions[0]?.textContent).toBe("Fortnite"));
  expect(button.disabled).toBe(false);
  expect(screen.queryByText(/No categories found/)).toBeNull();
});

test("a search with no results shows a hint and keeps the selection", async () => {
  mockApi({ "GET /status": idle, "GET /categories": [] });
  setup();
  await searchFor("just chatting");
  expect(await screen.findByText(/No categories found.*use Other/)).toBeTruthy();
  const category = screen.getByRole("combobox", { name: "Category" }) as HTMLSelectElement;
  expect(category.selectedOptions[0]?.textContent).toBe("Chess");
});

test("search errors are still shown", async () => {
  mockApi({
    "GET /status": idle,
    "GET /categories": Response.json(
      { error: "streamlabs.httpError", params: { status: 503, body: "busy" } },
      { status: 502 },
    ),
  });
  setup();
  await searchFor("chess");
  expect((await screen.findByRole("alert")).textContent).toContain("Streamlabs replied 503: busy");
});

test("automatic sends no target, so the core picks the best one OBS has", async () => {
  const calls = mockApi({ "GET /status": idle });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Go live" }));
  await waitFor(() =>
    expect(calls.find((c) => c.route === "POST /start")?.body).not.toHaveProperty("target"),
  );
});

test("a saved target that is no longer listed falls back to automatic", async () => {
  const calls = mockApi({ "GET /status": { ...idle, lastTarget: "gone" } });
  setup();
  const target = (await screen.findByRole("combobox", {
    name: "Stream from",
  })) as HTMLSelectElement;
  expect(target.value).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "Go live" }));
  await waitFor(() =>
    expect(calls.find((c) => c.route === "POST /start")?.body).not.toHaveProperty("target"),
  );
});

test("the last target used is preselected", async () => {
  mockApi({ "GET /status": { ...idle, lastTarget: "obs-main" } });
  setup();
  const target = (await screen.findByRole("combobox", {
    name: "Stream from",
  })) as HTMLSelectElement;
  expect(target.value).toBe("obs-main");
});

test("an unavailable target asks in a modal: copy and paste or cancel", async () => {
  const unavailable = () =>
    Response.json(
      { error: "golive.targetUnavailable", params: { target: "Aitum Vertical" } },
      { status: 409 },
    );
  const calls = mockApi({
    "GET /status": { ...idle, lastTarget: "aitum-vertical" },
    "POST /start": unavailable,
  });
  const appRoot = document.createElement("div");
  appRoot.id = "root";
  document.body.append(appRoot);
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Go live" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(dialog.textContent).toContain("Aitum Vertical is not available");
  // The rest of the app cannot be used while the question is open.
  expect(appRoot.hasAttribute("inert")).toBe(true);
  expect(document.activeElement?.textContent).toBe("Copy and paste instead");

  // Escape (or Cancel) closes it and starts nothing else.
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(appRoot.hasAttribute("inert")).toBe(false);
  expect(calls.filter((c) => c.route === "POST /start")).toHaveLength(1);

  fireEvent.click(screen.getByRole("button", { name: "Go live" }));
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Go live" }));
  fireEvent.click(await screen.findByRole("button", { name: "Copy and paste instead" }));
  await waitFor(() =>
    expect(calls.filter((c) => c.route === "POST /start").at(-1)?.body).toMatchObject({
      target: "clipboard",
    }),
  );
  expect((screen.getByRole("combobox", { name: "Stream from" }) as HTMLSelectElement).value).toBe(
    "clipboard",
  );
  appRoot.remove();
});
