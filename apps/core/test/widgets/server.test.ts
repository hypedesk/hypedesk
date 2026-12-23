// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { connect as tcp } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as overlayRuntime from "@hypedesk/overlay-runtime";
import type { ChatMessage } from "@hypedesk/shared";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { type Bus, createBus } from "../../src/bus/index.ts";
import { type Db, openDb } from "../../src/db/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";
import { widgetFiles } from "./fixtures.ts";
import { makeZip } from "./zip.ts";

let root: string;
let api: ApiServer;
let db: Db;
let bus: Bus & { emitMessage(m: ChatMessage): void };
// The real bus, with a way to push a chat message as if a source had read it.
const testBus = () => {
  const base = createBus();
  const listeners = new Set<(m: ChatMessage) => void>();
  return {
    ...base,
    onMessage: (cb: (m: ChatMessage) => void) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    emitMessage: (m: ChatMessage) => {
      for (const cb of listeners) cb(m);
    },
  };
};
const none = { get: async () => null, set: async () => {}, delete: async () => false };
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "hd-widget-server-"));
  mkdirSync(join(root, "media", "clips"), { recursive: true });
  writeFileSync(join(root, "media", "clips", "a b.webm"), "webm");
  writeFileSync(join(root, "media", "notes.txt"), "secret notes");
  db = await openDb();
  bus = testBus();
  api = await start();
});
/** The core on the same data; `widgetPort` 0 picks a free port. */
const start = (widgetPort = 0) =>
  startApi({
    bus,
    secrets: new SecretStore(none),
    port: 0,
    db,
    widgets: {
      dir: join(root, "widgets"),
      officialDir: join(root, "official"),
      mediaDir: join(root, "media"),
      port: widgetPort,
      previewTtlMs: 300,
    },
  });
afterEach(async () => {
  await api.close();
  await db.destroy();
  rmSync(root, { recursive: true, force: true });
});

const core = (path: string) => `http://127.0.0.1:${api.port}${path}`;
const widgetOrigin = () => `http://127.0.0.1:${api.widgetPort}`;
const w = (path: string) => `${widgetOrigin()}${path}`;
const send = (url: string, body: unknown, method = "POST", headers: Record<string, string> = {}) =>
  fetch(url, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
const toZip = (files: Map<string, Buffer>) =>
  makeZip(Object.fromEntries([...files].map(([p, d]) => [`my-widget/${p}`, d])));

interface Installed {
  id: string;
  instances: { id: string; name: string; url: string }[];
}
async function install(files = widgetFiles()): Promise<Installed> {
  const res = await send(core("/api/widgets"), { zip: toZip(files).toString("base64") });
  expect(res.status).toBe(201);
  return (await res.json()) as Installed;
}

type Frame = { type: string; data?: unknown; replay?: boolean };
function connect(instanceId: string, origin = widgetOrigin(), query = "") {
  const ws = new WebSocket(w(`/w/${instanceId}/ws${query}`).replace("http", "ws"), {
    headers: { origin },
  } as never);
  const frames: Frame[] = [];
  const waiters: (() => void)[] = [];
  ws.onmessage = (e) => {
    frames.push(JSON.parse(String(e.data)));
    for (const f of waiters.splice(0)) f();
  };
  const next = async (type: string): Promise<Frame> => {
    for (;;) {
      const i = frames.findIndex((f) => f.type === type);
      if (i >= 0) return frames.splice(i, 1)[0] as Frame;
      await new Promise<void>((r) => waiters.push(r));
    }
  };
  const closed = new Promise<number>((r) => {
    ws.onclose = (e) => r(e.code);
  });
  const opened = new Promise<string>((r) => {
    ws.onopen = () => r("open");
    ws.onerror = () => r("error");
  });
  return { ws, frames, next, closed, opened };
}

const message = (text: string): ChatMessage =>
  ({
    id: `m-${text}`,
    platform: "twitch",
    sourceId: "twitch:test",
    user: {
      platform: "twitch",
      id: "u1",
      login: "viewer",
      displayName: "Viewer",
      badges: [],
      roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
    },
    text,
    fragments: [{ type: "text", text }],
    timestamp: Date.now(),
    raw: { private: true },
  }) as ChatMessage;

describe("origin isolation", () => {
  test("listens on its own port", () => {
    expect(api.widgetPort).toBeGreaterThan(0);
    expect(api.widgetPort).not.toBe(api.port);
  });

  test("the core API rejects calls and WebSockets from the widget origin", async () => {
    const headers = { origin: widgetOrigin() };
    expect((await fetch(core("/api/config"), { headers })).status).toBe(403);
    expect((await send(core("/api/widgets"), { path: root }, "POST", headers)).status).toBe(403);
    expect(
      (await send(core("/api/actions/twitch/send"), { text: "x" }, "POST", headers)).status,
    ).toBe(403);
    const ws = new WebSocket(core("/api/ws").replace("http", "ws"), { headers } as never);
    expect(
      await new Promise((r) => {
        ws.onopen = () => r("open");
        ws.onerror = () => r("error");
      }),
    ).toBe("error");
  });

  test("the widget origin serves no core API", async () => {
    for (const path of ["/api/config", "/api/widgets", "/api/ws", "/", "/overlay/alerts"])
      expect((await fetch(w(path))).status).toBe(404);
    expect((await send(w("/api/actions/twitch/send"), { text: "x" })).status).toBe(404);
  });

  test("refuses foreign Host names (DNS rebinding)", async () => {
    const { request } = await import("node:http");
    const status = await new Promise<number>((resolve) => {
      request(
        {
          host: "127.0.0.1",
          port: api.widgetPort,
          path: "/runtime.js",
          headers: { host: "evil.example" },
        },
        (res) => resolve(res.statusCode ?? 0),
      ).end();
    });
    expect(status).toBe(403);
  });
});

describe("instances", () => {
  test("stores the editor canvas per instance, horizontal by default (#409)", async () => {
    const { instances } = await install();
    const [instance] = instances as { id: string; canvas?: string }[];
    expect(instance?.canvas).toBe("horizontal");
    const path = core(`/api/widgets/instances/${instance?.id}`);
    const res = await send(path, { canvas: "vertical" }, "PUT");
    expect(res.status).toBe(200);
    expect(((await res.json()) as { canvas: string }).canvas).toBe("vertical");
    expect((await send(path, { canvas: "square" }, "PUT")).status).toBe(400);
    const list = (await (await fetch(core("/api/widgets"))).json()) as {
      instances: { canvas: string }[];
    }[];
    expect(list[0]?.instances[0]?.canvas).toBe("vertical");
  });
});

describe("serving", () => {
  test("serves the instance page with placeholders filled and the widget CSP", async () => {
    const { instances } = await install(
      widgetFiles("hello", { "data.json": JSON.stringify({ title: "<b>Hi & bye</b>" }) }),
    );
    const [instance] = instances;
    expect(instance?.url).toBe(`${widgetOrigin()}/w/${instance?.id}/`);
    const res = await fetch(instance?.url ?? "");
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self';");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const html = await res.text();
    expect(html).toContain('<div id="x">&lt;b&gt;Hi &amp; bye&lt;/b&gt;</div>');
    expect(html).toContain('<script src="/runtime.js"></script>');
    expect(html).toContain(`"id":"${instance?.id}"`);
    const css = await fetch(w(`/w/${instance?.id}/widget.css`));
    expect(css.headers.get("content-type")).toContain("text/css");
    expect(await css.text()).toBe("#x{color:#ffffff}");
    expect(await (await fetch(w(`/w/${instance?.id}/widget.js`))).text()).toBe(
      'window.TITLE = "\\u003cb\\u003eHi \\u0026 bye\\u003c/b\\u003e";',
    );
    const asset = await fetch(w(`/w/${instance?.id}/assets/a.png`));
    expect(asset.headers.get("content-type")).toBe("image/png");
    expect(await asset.text()).toBe("png");
    expect((await fetch(w(`/w/${instance?.id}`), { redirect: "manual" })).status).toBe(301);
  });

  test("network permission allows https: scripts, styles and fonts", async () => {
    const manifest = JSON.parse(widgetFiles().get("widget.json")?.toString() ?? "{}");
    const { instances } = await install(
      widgetFiles("net", {
        "widget.json": JSON.stringify({ ...manifest, id: "net", permissions: { network: true } }),
      }),
    );
    const csp = (await fetch(instances[0]?.url ?? "")).headers.get("content-security-policy");
    expect(csp).toContain("script-src 'self' https:");
  });

  test("blocks traversal, unknown instances and file types outside the allowlist", async () => {
    const { instances } = await install();
    const id = instances[0]?.id;
    for (const path of [
      `/w/${id}/..%2F..%2Finstances.json`,
      `/w/${id}/%2e%2e/%2e%2e/instances.json`,
      `/w/${id}/assets/..%5C..%5Cfields.json`,
      `/w/${id}/missing.png`,
      "/w/nope/",
      "/w/nope/widget.js",
      "/library/..%2Fwidgets%2Finstances.json",
      "/library/notes.txt",
    ])
      expect((await fetch(w(path))).status, path).toBe(404);
    expect(await (await fetch(w("/library/clips/a%20b.webm"))).text()).toBe("webm");
  });

  test("/runtime.js serves the runtime bundle (#309)", async () => {
    const script = (overlayRuntime as { RUNTIME_SCRIPT?: string }).RUNTIME_SCRIPT;
    const res = await fetch(w("/runtime.js"));
    expect(res.status).toBe(script === undefined ? 503 : 200);
    if (script !== undefined) expect(await res.text()).toBe(script);
  });
});

describe("install", () => {
  test("refuses zip-slip, bad types and invalid manifests with the reason", async () => {
    const slip = makeZip({ "widget.json": "{}", "../../evil.js": "x" });
    let res = await send(core("/api/widgets"), { zip: slip.toString("base64") });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_path", path: "../../evil.js" });
    res = await send(core("/api/widgets"), {
      files: { "widget.json": Buffer.from("{}").toString("base64"), "x.exe": "AA==" },
    });
    expect(await res.json()).toEqual({ error: "file_type", path: "x.exe" });
    res = await send(core("/api/widgets"), {
      zip: toZip(widgetFiles("Bad")).toString("base64"),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("invalid_widget");
  });

  test("installs from a folder or a .zip on disk; a second install needs replace", async () => {
    const folder = join(root, "src-widget");
    for (const [p, d] of widgetFiles()) {
      mkdirSync(join(folder, p, ".."), { recursive: true });
      writeFileSync(join(folder, p), d);
    }
    expect((await send(core("/api/widgets"), { path: folder })).status).toBe(201);
    writeFileSync(join(root, "w.zip"), toZip(widgetFiles()));
    expect((await send(core("/api/widgets"), { path: join(root, "w.zip") })).status).toBe(409);
    expect(
      (await send(core("/api/widgets"), { path: join(root, "w.zip"), replace: true })).status,
    ).toBe(201);
    expect((await send(core("/api/widgets"), { path: join(root, "missing") })).status).toBe(400);
    const list = (await (await fetch(core("/api/widgets"))).json()) as Installed[];
    expect(list.map((x) => x.id)).toEqual(["hello"]);
  });

  test("dryRun validates and previews an install without installing (#313)", async () => {
    const zip = toZip(widgetFiles()).toString("base64");
    let res = await send(core("/api/widgets"), { zip, dryRun: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: "hello",
      name: "Hello",
      author: "HypeDesk",
      license: "MIT",
      permissions: { network: false },
      exists: false,
    });
    expect(await (await fetch(core("/api/widgets"))).json()).toEqual([]);
    await install();
    res = await send(core("/api/widgets"), { zip, dryRun: true });
    expect((await res.json()).exists).toBe(true);
    res = await send(core("/api/widgets"), {
      zip: toZip(widgetFiles("hello", { "fields.json": "{" })).toString("base64"),
      dryRun: true,
    });
    expect(res.status).toBe(400);
    expect((await res.json()).issues[0].file).toBe("fields.json");
  });

  test("lists each widget's own media files for the settings form's picker (#313)", async () => {
    await install(
      widgetFiles("hello", { "assets/clips/b.webm": "webm", "assets/ding.mp3": "mp3" }),
    );
    const [listed] = (await (await fetch(core("/api/widgets"))).json()) as {
      assets: { path: string; type: string }[];
    }[];
    expect(listed?.assets).toEqual([
      { path: "assets/a.png", type: "image-input" },
      { path: "assets/clips/b.webm", type: "video-input" },
      { path: "assets/ding.mp3", type: "sound-input" },
    ]);
  });
});

describe("read-only socket", () => {
  test("replays the session, then load; pushes live frames without raw; ignores input", async () => {
    bus.emitMessage(message("before"));
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    const c = connect(id);
    const replayed = await c.next("message");
    expect(replayed.replay).toBe(true);
    const load = (await c.next("load")) as { data: Record<string, unknown> };
    expect(load.data).toMatchObject({
      instance: { id, name: "Hello", widgetId: "hello" },
      widget: { id: "hello", version: "1.0.0" },
      fieldData: { title: "Hi", color: "#ffffff", widgetDuration: 0 },
      channel: {},
      currency: { code: "USD", symbol: "$" },
    });
    c.ws.send(JSON.stringify({ type: "send", text: "hacked" }));
    bus.emitMessage(message("live"));
    const live = (await c.next("message")) as { data: ChatMessage; replay?: boolean };
    expect(live.replay).toBeUndefined();
    expect(live.data.text).toBe("live");
    expect("raw" in live.data).toBe(false);
    c.ws.close();
  });

  test("refuses a foreign Origin; closes 4404 for unknown and removed instances", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    expect(await connect(id, "https://evil.example").opened).toBe("error");
    expect(await connect("nope").closed).toBe(4404);
    const c = connect(id);
    await c.next("load");
    expect(
      (
        await fetch(core(`/api/widgets/instances/${id}`), {
          method: "DELETE",
          headers: { "content-type": "application/json" },
        })
      ).status,
    ).toBe(204);
    expect(await c.closed).toBe(4404);
  });

  test("pushes settings, buttons and reloads to the right instances", async () => {
    const manifest = JSON.parse(widgetFiles().get("fields.json")?.toString() ?? "{}");
    const { instances } = await install(
      widgetFiles("hello", {
        "fields.json": JSON.stringify({
          ...manifest,
          ping: { type: "button", label: "Ping", value: "pinged" },
        }),
      }),
    );
    const first = instances[0]?.id ?? "";
    const added = await send(core("/api/widgets/hello/instances"), {
      name: "Vertical",
      data: { title: "V" },
    });
    expect(added.status).toBe(201);
    const second = ((await added.json()) as { id: string }).id;
    const a = connect(first);
    const b = connect(second);
    expect(((await b.next("load")).data as { fieldData: { title: string } }).fieldData.title).toBe(
      "V",
    );
    await a.next("load");
    expect(
      (await send(core(`/api/widgets/instances/${second}`), { data: { title: "V2" } }, "PUT"))
        .status,
    ).toBe(200);
    expect(await b.next("settings")).toMatchObject({ data: { fieldData: { title: "V2" } } });
    expect(
      (await send(core(`/api/widgets/instances/${first}/button`), { field: "ping" })).status,
    ).toBe(204);
    expect(await a.next("button")).toEqual({
      type: "button",
      data: { field: "ping", value: "pinged" },
    });
    expect(
      (await send(core(`/api/widgets/instances/${first}/button`), { field: "title" })).status,
    ).toBe(400);
    expect((await send(core("/api/widgets/hello/data"), { title: "D" }, "PUT")).status).toBe(204);
    expect(await a.next("settings")).toMatchObject({ data: { fieldData: { title: "D" } } });
    expect((await send(core("/api/widgets/hello/data"), { color: "x;}" }, "PUT")).status).toBe(400);
    expect(await (await fetch(core("/api/widgets/hello/data"))).json()).toEqual({ title: "D" });
    await send(core("/api/widgets"), {
      zip: toZip(widgetFiles()).toString("base64"),
      replace: true,
    });
    await a.next("reload");
    await b.next("reload");
    expect(b.frames.some((f) => f.type === "button")).toBe(false);
    a.ws.close();
    b.ws.close();
  });
});

describe("alert hold", () => {
  const testAlert = () => send(core("/api/alerts/test"), { type: "follow", platform: "twitch" });
  const current = async () =>
    (
      (await (await fetch(core("/api/alerts"))).json()) as {
        current?: { endsAt: number; play: number };
      }
    ).current;
  const holding = (seconds: number) =>
    widgetFiles("hold", {
      "widget.json": JSON.stringify({
        id: "hold",
        name: "Hold",
        author: "x",
        version: "1.0.0",
        license: "MIT",
      }),
      "data.json": JSON.stringify({ widgetDuration: seconds }),
    });

  test("every open instance gets the alert; the queue resumes after the slowest one", async () => {
    const { instances } = await install(holding(30));
    const one = instances[0]?.id ?? "";
    const added = await send(core("/api/widgets/hold/instances"), { name: "Two" });
    const two = ((await added.json()) as { id: string }).id;
    const a = connect(one);
    const b = connect(two);
    await a.next("load");
    await b.next("load");
    await testAlert();
    const frame = (await a.next("alert")) as { data: { play: number; alert: { test?: boolean } } };
    expect((await b.next("alert")).data).toEqual(frame.data);
    expect(frame.data.alert.test).toBe(true);
    const now = await current();
    expect(now?.play).toBe(frame.data.play);
    expect((now?.endsAt ?? 0) - Date.now()).toBeGreaterThan(25_000);
    expect((await send(w(`/w/${one}/resume`), { play: frame.data.play })).status).toBe(204);
    expect((await send(w(`/w/${one}/resume`), { play: 999 })).status).toBe(204);
    expect(await current()).toBeDefined();
    await send(w(`/w/${two}/resume`), { play: frame.data.play });
    expect(await current()).toBeUndefined();
    a.ws.close();
    b.ws.close();
  });

  test("a holding instance that closes no longer holds; skip reaches the widgets", async () => {
    const { instances } = await install(holding(30));
    const id = instances[0]?.id ?? "";
    const a = connect(id);
    await a.next("load");
    await testAlert();
    await a.next("alert");
    a.ws.close();
    await a.closed;
    await expect.poll(current).toBeUndefined();
    const b = connect(id);
    await b.next("load");
    await testAlert();
    const { data } = (await b.next("alert")) as { data: { play: number } };
    await fetch(core("/api/alerts/skip"), {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    expect(await b.next("skip")).toEqual({ type: "skip", data: { play: data.play } });
    b.ws.close();
  });

  test("after a skip, the next alert's own widgets can release it (#513)", async () => {
    const { instances } = await install(holding(30));
    const id = instances[0]?.id ?? "";
    const a = connect(id);
    await a.next("load");
    await testAlert();
    await testAlert();
    await a.next("alert");
    await fetch(core("/api/alerts/skip"), {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    const next = (await a.next("alert")) as { data: { play: number } };
    expect((await current())?.play).toBe(next.data.play);
    await send(w(`/w/${id}/resume`), { play: next.data.play });
    expect(await current()).toBeUndefined();
    a.ws.close();
  });

  test("without holding widgets the queue keeps its own duration", async () => {
    await install();
    await testAlert();
    const now = await current();
    expect((now?.endsAt ?? 0) - Date.now()).toBeLessThan(7000);
  });

  test("writes need this origin and JSON", async () => {
    const { instances } = await install(holding(30));
    const id = instances[0]?.id ?? "";
    expect(
      (await send(w(`/w/${id}/resume`), { play: 1 }, "POST", { origin: "https://evil.example" }))
        .status,
    ).toBe(403);
    const form = await fetch(w(`/w/${id}/resume`), { method: "POST", body: "play=1" });
    expect(form.status).toBe(415);
  });
});

describe("store", () => {
  test("get and set values per user, pushed to every widget as kvstore", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    const c = connect(id);
    await c.next("load");
    expect((await fetch(w(`/w/${id}/store/score`))).status).toBe(404);
    expect((await send(w(`/w/${id}/store/score`), { n: 3 }, "PUT")).status).toBe(204);
    expect(await c.next("kvstore")).toEqual({
      type: "kvstore",
      data: { key: "score", value: { n: 3 } },
    });
    expect(await (await fetch(w(`/w/${id}/store/score`))).json()).toEqual({ n: 3 });
    expect((await send(w(`/w/${id}/store/bad key!`), 1, "PUT")).status).toBe(400);
    expect((await send(w(`/w/${id}/store/big`), "x".repeat(70_000), "PUT")).status).toBe(413);
    expect(
      (await send(w(`/w/${id}/store/score`), 1, "PUT", { origin: "https://evil.example" })).status,
    ).toBe(403);
    expect((await send(w("/w/nope/store/score"), 1, "PUT")).status).toBe(404);
    c.ws.close();
  });
});

describe("body limit (#518)", () => {
  // Only the headers are sent: the 413 must come without waiting for the 5 MB the header promises.
  test.each(["/store/big", "/resume"])(
    "%s refuses an oversized Content-Length unread",
    async (path) => {
      const { instances } = await install();
      const id = instances[0]?.id ?? "";
      const sock = tcp(api.widgetPort ?? 0, "127.0.0.1");
      const head = await new Promise<string>((resolve, reject) => {
        sock.once("error", reject);
        sock.once("data", (d) => resolve(String(d)));
        sock.write(
          `${path === "/resume" ? "POST" : "PUT"} /w/${id}${path} HTTP/1.1\r\nHost: 127.0.0.1\r\n` +
            "Content-Type: application/json\r\nContent-Length: 5000000\r\n\r\n",
        );
      });
      sock.destroy();
      expect(head).toMatch(/^HTTP\/1.1 413/);
    },
  );
});

describe("stream info (#311)", () => {
  test("load carries the current stream info and changes are pushed", async () => {
    api.streamInfo.update({ platform: "twitch", category: "Just Chatting", updatedAt: Date.now() });
    const { instances } = await install();
    const c = connect(instances[0]?.id ?? "");
    const load = (await c.next("load")) as { data: { streamInfo: unknown } };
    expect(JSON.stringify(load.data.streamInfo)).toContain("Just Chatting");
    api.streamInfo.update({ platform: "twitch", title: "Ranked", updatedAt: Date.now() });
    expect(JSON.stringify((await c.next("streamInfo")).data)).toContain("Ranked");
    c.ws.close();
  });
});

describe("goals (#310)", () => {
  test("load carries the goals and every change is pushed as a `goals` frame", async () => {
    const goal = await api.goals.create({ title: "Subs", metric: "subs", target: 10 });
    const { instances } = await install();
    const c = connect(instances[0]?.id ?? "");
    const load = (await c.next("load")) as { data: { goals: unknown } };
    expect(load.data.goals).toEqual([goal]);
    await api.goals.adjust(goal.id, 3);
    expect((await c.next("goals")).data).toEqual([{ ...goal, current: 3 }]);
    c.ws.close();
  });
});

describe("theme, media library and old overlay URLs (#312)", () => {
  test("pages carry the active theme as CSS variables and reload when it changes", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    const html = await (await fetch(w(`/w/${id}/`))).text();
    expect(html).toMatch(/<style id="hypedesk-theme">:root \{[^<]*--color-overlay-text:/);
    expect(html.indexOf("hypedesk-theme")).toBeLessThan(html.indexOf("widget.css"));
    const a = connect(id);
    await a.next("load");
    expect(
      (await send(core("/api/themes/active"), { id: "builtin:high-contrast" }, "PUT")).status,
    ).toBe(204);
    await a.next("reload");
    a.ws.close();
  });

  test("GET /api/media lists the library's media files by input type", async () => {
    writeFileSync(join(root, "media", "Title.otf"), "otf!");
    const res = await fetch(core("/api/media"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([
      { path: "Title.otf", type: "font-input", size: 4 },
      { path: "clips/a b.webm", type: "video-input", size: 4 },
    ]);
    expect((await fetch(w("/library/Title.otf"))).headers.get("content-type")).toBe("font/otf");
  });

  test("/overlay/chat and /overlay/alerts point to the widget that replaced them", async () => {
    const moved = await fetch(core("/overlay/alerts?lang=es"), { redirect: "manual" });
    expect(moved.status).toBe(200);
    expect(await moved.text()).toContain("Alert Box");
    const { instances } = await install(widgetFiles("chat"));
    const res = await fetch(core("/overlay/chat?lang=es&platforms=twitch"), { redirect: "manual" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`${instances[0]?.url}?lang=es`);
  });
});

describe("preview sessions (#410)", () => {
  const startPreview = async (id: string) => {
    const res = await send(core(`/api/widgets/instances/${id}/preview`), {});
    expect(res.status).toBe(201);
    return (await res.json()) as { token: string; url: string };
  };
  const preview = (id: string, token: string) =>
    connect(id, widgetOrigin(), `?preview=${encodeURIComponent(token)}`);
  const previewTest = (
    id: string,
    token: string,
    body: unknown = { type: "follow", platform: "twitch" },
  ) => send(core(`/api/widgets/instances/${id}/preview/${token}/test`), body);
  const alertState = async () => (await fetch(core("/api/alerts"))).json();
  const holding = widgetFiles("hold", {
    "widget.json": JSON.stringify({
      id: "hold",
      name: "Hold",
      author: "x",
      version: "1.0.0",
      license: "MIT",
    }),
    "data.json": JSON.stringify({ widgetDuration: 30 }),
  });

  test("POST opens a session with a random token; the page and socket take it", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    const a = await startPreview(id);
    const b = await startPreview(id);
    expect(a.token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(a.token).not.toBe(b.token);
    expect(a.url).toBe(w(`/w/${id}/?preview=${a.token}`));
    const page = await fetch(a.url);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<div id="x">Hi</div>');
    const p = preview(id, a.token);
    expect((await p.next("load")).data).toMatchObject({ instance: { id } });
    p.ws.close();
    expect((await send(core("/api/widgets/instances/nope/preview"), {})).status).toBe(404);
  });

  test("unknown or expired tokens: 404, socket closed 4404 with no frames", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    expect((await fetch(w(`/w/${id}/?preview=nope`))).status).toBe(404);
    const bad = preview(id, "nope");
    expect(await bad.closed).toBe(4404);
    expect(bad.frames).toEqual([]);
    expect((await previewTest(id, "nope")).status).toBe(404);
    // A token only works for its own instance.
    const added = await send(core("/api/widgets/hello/instances"), { name: "Two" });
    const other = ((await added.json()) as { id: string }).id;
    const { token } = await startPreview(id);
    expect((await fetch(w(`/w/${other}/?preview=${token}`))).status).toBe(404);
    expect((await previewTest(other, token)).status).toBe(404);
  });

  test("DELETE ends the session and closes its socket", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    const { token } = await startPreview(id);
    const p = preview(id, token);
    await p.next("load");
    const del = await fetch(core(`/api/widgets/instances/${id}/preview/${token}`), {
      method: "DELETE",
      headers: { "content-type": "application/json" },
    });
    expect(del.status).toBe(204);
    expect(await p.closed).toBe(4404);
    expect((await previewTest(id, token)).status).toBe(404);
    const again = await fetch(core(`/api/widgets/instances/${id}/preview/${token}`), {
      method: "DELETE",
      headers: { "content-type": "application/json" },
    });
    expect(again.status).toBe(404);
  });

  test("a session expires when its socket closes, after a reload's grace", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    const { token } = await startPreview(id);
    const p = preview(id, token);
    await p.next("load");
    p.ws.close();
    await p.closed;
    // A page reload reconnects at once with the same token.
    const reloaded = preview(id, token);
    await reloaded.next("load");
    reloaded.ws.close();
    await reloaded.closed;
    await expect.poll(async () => (await previewTest(id, token)).status).toBe(404);
    // Never connected: short-lived too.
    const unused = await startPreview(id);
    await expect.poll(async () => (await previewTest(id, unused.token)).status).toBe(404);
  });

  test("a preview socket gets stream data but no queue alerts, and never holds the queue", async () => {
    const { instances } = await install(holding);
    const id = instances[0]?.id ?? "";
    const { token } = await startPreview(id);
    const p = preview(id, token);
    await p.next("load");
    await send(core("/api/alerts/test"), { type: "follow", platform: "twitch" });
    // No open instance but the preview: the queue keeps its own duration.
    const state = (await alertState()) as { current?: { endsAt: number } };
    expect((state.current?.endsAt ?? 0) - Date.now()).toBeLessThan(7000);
    bus.emitMessage(message("hi"));
    expect(((await p.next("message")).data as ChatMessage).text).toBe("hi");
    expect(p.frames.some((f) => f.type === "alert")).toBe(false);
    p.ws.close();
  });

  test("Test sends an alert to that preview socket only, outside the queue", async () => {
    const { instances } = await install(holding);
    const id = instances[0]?.id ?? "";
    const live = connect(id);
    const one = await startPreview(id);
    const two = await startPreview(id);
    const p1 = preview(id, one.token);
    const p2 = preview(id, two.token);
    await Promise.all([live.next("load"), p1.next("load"), p2.next("load")]);
    const before = await alertState();
    expect((await previewTest(id, one.token, { type: "nope" })).status).toBe(400);
    expect(
      (await previewTest(id, one.token, { type: "tiktokGift", platform: "tiktok", amount: 5 }))
        .status,
    ).toBe(204);
    const { data } = (await p1.next("alert")) as {
      data: { play: number; alert: { test?: boolean; event: Record<string, unknown> } };
    };
    expect(data.alert.test).toBe(true);
    expect(data.alert.event).toMatchObject({ type: "tiktokGift", platform: "tiktok", amount: 5 });
    expect(await alertState()).toEqual(before);
    // Frames arrive in order: once the message is in, no alert came before it.
    bus.emitMessage(message("marker"));
    await Promise.all([live.next("message"), p2.next("message")]);
    expect(live.frames.some((f) => f.type === "alert")).toBe(false);
    expect(p2.frames.some((f) => f.type === "alert")).toBe(false);
    for (const c of [live, p1, p2]) c.ws.close();
  });

  const draft = (id: string, token: string, data: unknown) =>
    send(core(`/api/widgets/instances/${id}/preview/${token}`), { data }, "PUT");
  const saved = async (id: string) =>
    (
      (await (await fetch(core("/api/widgets"))).json()) as {
        instances: { id: string; data: object }[];
      }[]
    )
      .flatMap((x) => x.instances)
      .find((i) => i.id === id)?.data;

  test("a draft goes to that preview socket only; saved data and live overlays are unchanged (#411)", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    const live = connect(id);
    const one = await startPreview(id);
    const two = await startPreview(id);
    const p1 = preview(id, one.token);
    const p2 = preview(id, two.token);
    await Promise.all([live.next("load"), p1.next("load"), p2.next("load")]);
    // No placeholder uses the duration: a settings frame, no reload.
    expect((await draft(id, one.token, { widgetDuration: 5 })).status).toBe(204);
    const { data } = (await p1.next("settings")) as {
      data: { fieldData: Record<string, unknown> };
    };
    expect(data.fieldData).toMatchObject({ title: "Hi", widgetDuration: 5 });
    expect(p1.frames.some((f) => f.type === "reload")).toBe(false);
    expect(await saved(id)).toEqual({});
    bus.emitMessage(message("marker"));
    await Promise.all([live.next("message"), p2.next("message")]);
    for (const c of [live, p2]) expect(c.frames.some((f) => f.type === "settings")).toBe(false);
    // A reconnect (or a reload) of the preview loads the draft; a live page loads the saved data.
    const again = preview(id, one.token);
    expect((await again.next("load")).data).toMatchObject({ fieldData: { widgetDuration: 5 } });
    const other = connect(id);
    expect((await other.next("load")).data).toMatchObject({ fieldData: { widgetDuration: 0 } });
    for (const c of [live, p1, p2, again, other]) c.ws.close();
  });

  test("a draft of a {{field}} used by the page reloads the preview, rendered with the draft", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    const { token, url } = await startPreview(id);
    const p = preview(id, token);
    await p.next("load");
    expect((await draft(id, token, { title: "<Draft>" })).status).toBe(204);
    await p.next("reload");
    expect(p.frames.some((f) => f.type === "settings")).toBe(false);
    const page = await (await fetch(url)).text();
    expect(page).toContain('<div id="x">&lt;Draft&gt;</div>');
    // Its CSS and JS come from the same session, so they are filled with the draft too.
    expect(page).toContain(`href="widget.css?preview=${token}"`);
    expect(page).toContain(`src="widget.js?preview=${token}"`);
    expect(await (await fetch(w(`/w/${id}/widget.css?preview=${token}`))).text()).toBe(
      "#x{color:#ffffff}",
    );
    expect(await (await fetch(w(`/w/${id}/`))).text()).toContain('<div id="x">Hi</div>');
    // Same value again: nothing changed, nothing to reload.
    expect((await draft(id, token, { title: "<Draft>" })).status).toBe(204);
    await p.next("settings");
    p.ws.close();
  });

  test("an invalid draft is refused with its issues; an unknown session is 404", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    const { token } = await startPreview(id);
    const bad = await draft(id, token, { color: "red;}" });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: "invalid_data", issues: [{ field: "color" }] });
    expect((await draft(id, token, "nope")).status).toBe(400);
    expect((await draft(id, "nope", {})).status).toBe(404);
  });

  test("Save reaches live overlays; the preview keeps showing its draft", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    const live = connect(id);
    const { token } = await startPreview(id);
    const p = preview(id, token);
    await Promise.all([live.next("load"), p.next("load")]);
    expect((await draft(id, token, { widgetDuration: 5 })).status).toBe(204);
    await p.next("settings");
    await send(core(`/api/widgets/instances/${id}`), { data: { widgetDuration: 7 } }, "PUT");
    expect((await live.next("settings")).data).toMatchObject({ fieldData: { widgetDuration: 7 } });
    expect((await p.next("settings")).data).toMatchObject({ fieldData: { widgetDuration: 5 } });
    for (const c of [live, p]) c.ws.close();
  });
});

describe("core restart (#396)", () => {
  /** Stops the core and starts it again on the same widget port, as closing and opening the app does. */
  const restart = async () => {
    const port = api.widgetPort ?? 0;
    await api.close();
    api = await start(port);
  };

  test("shutdown closes widget sockets with 1001 (going away), not 4404 (instance gone)", async () => {
    const { instances } = await install();
    const c = connect(instances[0]?.id ?? "");
    await c.next("load");
    await restart();
    expect(await c.closed).toBe(1001);
  });

  test("the page survives a core restart: the runtime reconnects and gets alerts", async () => {
    const { instances } = await install();
    const id = instances[0]?.id ?? "";
    const window = new EventTarget();
    const seen: string[] = [];
    const waiters: (() => void)[] = [];
    for (const type of ["onWidgetLoad", "onEventReceived", "onSessionUpdate"])
      window.addEventListener(type, (e) => {
        const detail = (e as CustomEvent).detail as { listener?: string };
        seen.push(detail.listener ? `${type}:${detail.listener}` : type);
        for (const f of waiters.splice(0)) f();
      });
    const until = async (what: string) => {
      while (!seen.includes(what)) await new Promise<void>((r) => waiters.push(r));
      seen.length = 0;
    };
    overlayRuntime.createRuntime({
      window,
      location: {
        protocol: "http:",
        host: `127.0.0.1:${api.widgetPort}`,
        pathname: `/w/${id}/`,
        reload: () => {},
      },
      WebSocket: WebSocket as never,
      fetch,
    });
    await until("onWidgetLoad");
    await restart();
    // The reconnect's `load` ends in a session update; then a test alert reaches the page.
    await until("onSessionUpdate");
    await send(core("/api/alerts/test"), { type: "follow", platform: "twitch" });
    await until("onEventReceived:hypedesk:alert");
    // Deleting the instance closes with 4404, which stops the runtime for good.
    await fetch(core(`/api/widgets/instances/${id}`), {
      method: "DELETE",
      headers: { "content-type": "application/json" },
    });
  });
});
