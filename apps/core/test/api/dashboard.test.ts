// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { dashboardRoutes } from "../../src/api/dashboard.ts";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";

const SENTINEL = "sentinel-outside-the-served-dir";
const INDEX = '<!doctype html><script type="module" src="/assets/app.js"></script>';
let root: string;
let dir: string;
let api: ApiServer;
let base: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "hypedesk-dash-"));
  dir = join(root, "site");
  mkdirSync(join(dir, "assets"), { recursive: true });
  // Outside the served directory: only a traversal could reach it.
  writeFileSync(join(root, "secret.txt"), SENTINEL);
  writeFileSync(join(dir, "index.html"), INDEX);
  writeFileSync(join(dir, "assets", "app.js"), "console.log(1)");
  writeFileSync(join(dir, "assets", "app.css"), "body{}");
  writeFileSync(join(dir, "assets", "font.woff2"), "");
  const none = { get: async () => null, set: async () => {}, delete: async () => false };
  api = await startApi({
    bus: createBus(),
    secrets: new SecretStore(none),
    port: 0,
    dashboardDir: dir,
  });
  base = `http://127.0.0.1:${api.port}`;
});
afterAll(async () => {
  await api.close();
  rmSync(root, { recursive: true, force: true });
});

test("serves index.html at / with a strict CSP", async () => {
  const res = await fetch(`${base}/?view=dock`);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/html");
  const csp = res.headers.get("content-security-policy") ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  expect(csp).toContain(`connect-src 'self' ws://127.0.0.1:${api.port}`);
  expect(await res.text()).toBe(INDEX);
  expect((await fetch(`${base}/`, { method: "HEAD" })).status).toBe(200);
});

test("frames only the widget origin, for the overlay editor preview (#409)", async () => {
  const csp = (await dashboardRoutes(dir)?.request("/"))?.headers.get("content-security-policy");
  expect(csp).not.toContain("frame-src");
  const widgets = dashboardRoutes(dir, "http://127.0.0.1:4849");
  expect((await widgets?.request("/"))?.headers.get("content-security-policy")).toContain(
    "frame-src http://127.0.0.1:4849",
  );
});

test.each([
  ["/assets/app.js", "text/javascript"],
  ["/assets/app.css", "text/css"],
  ["/assets/font.woff2", "font/woff2"],
])("serves %s as %s", async (path, type) => {
  const res = await fetch(base + path);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain(type);
});

// App navigation (BRIEF §6 v26, #438): every section and page route loads the dashboard.
test.each([
  "/overlays",
  "/overlays/widgets/w1",
  "/stream",
  "/connections",
  "/settings",
  "/settings/theme",
])("serves index.html for the section route %s", async (path) => {
  const res = await fetch(base + path);
  expect(res.status).toBe(200);
  expect(await res.text()).toBe(INDEX);
});

test.each(["/overlay", "/overlay/w1", "/api", "/api/status"])(
  "never serves index.html for %s",
  async (path) => {
    expect(await (await fetch(base + path)).text()).not.toBe(INDEX);
  },
);

test("falls back to index.html for client routes, not for missing files or the API", async () => {
  const route = await fetch(`${base}/settings/sources`);
  expect(route.status).toBe(200);
  expect(await route.text()).toBe(INDEX);
  expect((await fetch(`${base}/assets/missing.js`)).status).toBe(404);
  expect((await fetch(`${base}/api/nope`)).status).toBe(404);
  expect((await fetch(`${base}/overlay/nope`)).status).toBe(404);
});

test("keeps the API and overlays, and the Host/Origin checks (#22)", async () => {
  expect((await fetch(`${base}/api/sources`)).headers.get("content-type")).toContain("json");
  expect((await fetch(`${base}/overlay/chat`)).headers.get("content-type")).toContain("html");
  const evil = await fetch(`${base}/`, { headers: { origin: "http://evil.test" } });
  expect(evil.status).toBe(403);
  expect((await fetch(`${base}/`, { headers: { origin: base } })).status).toBe(200);
});

test.each([
  "/assets/..%2f..%2fsecret.txt",
  "/..%2fsecret.txt",
  "/assets/%2e%2e%2f..%2fsecret.txt",
  "/assets/..%5c..%5csecret.txt",
])("does not serve files outside the dashboard dir: %s", async (path) => {
  const res = await fetch(base + path);
  expect(await res.text()).not.toContain(SENTINEL);
  expect([400, 404]).toContain(res.status);
});
