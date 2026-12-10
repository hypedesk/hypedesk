// SPDX-License-Identifier: AGPL-3.0-only
import { highContrast, neutral, toCss } from "@hypedesk/theme-kit";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { type Db, openDb } from "../../src/db/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";

let api: ApiServer;
let db: Db;
beforeEach(async () => {
  const none = { get: async () => null, set: async () => {}, delete: async () => false };
  db = await openDb();
  api = await startApi({ bus: createBus(), secrets: new SecretStore(none), port: 0, db });
});
afterEach(async () => {
  await api.close();
  await db.destroy();
});

const url = (path: string) => `http://127.0.0.1:${api.port}${path}`;
const put = (path: string, body: unknown) =>
  fetch(url(path), {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("serves the chat overlay page with a strict CSP", async () => {
  const res = await fetch(url("/overlay/chat?lang=es&platforms=kick"));
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/html");
  expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
  const html = await res.text();
  expect(html).toContain('<html lang="es">');
  expect(html).toContain('"platforms":["kick"]');
});

test("serves the alert overlay page with a strict CSP (#59)", async () => {
  const res = await fetch(url("/overlay/alerts?canvas=v&platforms=tiktok"));
  expect(res.status).toBe(200);
  expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
  const html = await res.text();
  expect(html).toContain('data-canvas="v"');
  expect(html).toContain('"platforms":["tiktok"]');
  expect(html).toContain(toCss(neutral));
});

test("the overlay follows the active theme (#262)", async () => {
  expect(await (await fetch(url("/overlay/chat"))).text()).toContain(toCss(neutral));
  expect((await put("/api/themes/active", { id: "builtin:high-contrast" })).status).toBe(204);
  const html = await (await fetch(url("/overlay/chat"))).text();
  expect(html).toContain(toCss(highContrast));
  expect(html).not.toContain(toCss(neutral));
});

test("theme and layout changes are announced on /api/ws, so OBS sources follow them (#262)", async () => {
  const ws = new WebSocket(url("/api/ws").replace("http", "ws"));
  const frames: { type: string; data: unknown }[] = [];
  ws.onmessage = (e) => frames.push(JSON.parse(String(e.data)));
  await new Promise((r) => {
    ws.onopen = r;
  });
  await put("/api/themes/active", { id: "builtin:high-contrast" });
  // Installing a theme that is not active reloads nothing.
  await fetch(url("/api/themes"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "Other", mode: "dark", tokens: { accent: "#8B5CF6" } }),
  });
  await put("/api/layouts/main", {
    name: "Main",
    widgets: { "chat-1": { widget: "core.chat", settings: {} } },
    contexts: { desktop: { root: { tabs: ["chat-1"] } } },
  });
  await vi.waitFor(() =>
    expect(frames.filter((f) => f.type === "changed")).toEqual([
      { type: "changed", data: { what: "theme" } },
      { type: "changed", data: { what: "layouts", id: "main" } },
    ]),
  );
  ws.close();
});
